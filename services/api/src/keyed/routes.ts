/**
 * Purpose: the keyed API under `/api/v1/keyed` (Sprint 38), mounted by routes.ts only while API_KEYS_ENABLED is `on`,
 *          its own try/catch answering 500 `internal` in its own shape (never the public CORS answer). Each request, in
 *          this order (the fix round): with a tunnel secret, refused without Cloudflare's `x-brot-tunnel` (403
 *          `not_tunnel`, compared by digests); the client's address read as client-key.ts reads it (400 `no_client`),
 *          counted per address and per network (429); the key read from `Authorization: Bearer` (the scheme in any
 *          case), a missing or malformed one counted in a small bucket of its own and refused (401 `missing_key`, never
 *          touching an accepted key's budget); counted per key; the total's room checked; then the route resolved before
 *          the ledger counts it (reads: route, method, query and the campaign, reads.ts; a preparation: method, body,
 *          terms, snapshot, campaign, its limits and its gate, prepare.ts), so a refused request spends no quota; then a
 *          per-second cap and the ledger, the last check (401 `invalid_key`, unknown and revoked alike; 429
 *          `quota_exhausted` until the next UTC day; 503 `keys_unavailable` when the ledger cannot say: fail closed);
 *          the total charged only once the ledger has accepted the key. Every answer after the ledger carries the key's
 *          quota and use today. Nothing is logged or kept but the limiters' salted keys for their minute.
 * Version: 0.2.0 (the fix round: the order, the network and pre-auth limits, the cap before the ledger, its own 500)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { clientAddressOf, clientKeyOf, networkOf } from "../client-key";
import { createClientLimiter, type ClientLimit } from "../client-limit";
import type { Store } from "../store";
import type { TeamLabels } from "../team-labels";
import { keyedFail, toNextUtcDay } from "./http";
import type { Prepare } from "./join";
import { KEYED_PREFIX, presentedKey } from "./key";
import type { KeyLedger } from "./ledger";
import { createPerSecond, KEYED_LIMITS, type KeyedLimits } from "./limits";
import { createPrepareRoute, type Admit } from "./prepare";
import { checkRead, keyedRead, keyedReadOf } from "./reads";

export type KeyedHandler = (request: Request, url: URL, peer: string | null) => Promise<Response>;

export type KeyedDeps = {
  store: Store;
  labels?: TeamLabels;
  ledger: KeyLedger;
  prepare: Prepare;
  trustCf?: boolean;
  tunnelSecret?: string | null;
  limits?: KeyedLimits;
  /** Milliseconds, for the limiters; the quota's reset is computed from it too. */
  now?: () => number;
  salt?: Uint8Array;
};

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest();
const LIMITED = { "retry-after": "60" };

export function createKeyedHandler(d: KeyedDeps): KeyedHandler {
  const limits = d.limits ?? KEYED_LIMITS;
  const now = d.now ?? Date.now;
  const salt = d.salt ?? randomBytes(32);
  const limiter = (l: ClientLimit) => createClientLimiter(l, now);
  const [addresses, networks, preAuth] = [
    limiter(limits.perAddress),
    limiter(limits.perNetwork),
    limiter(limits.preAuth),
  ];
  const [keys, total] = [limiter(limits.perKey), limiter(limits.total)];
  const ledgerRate = createPerSecond(limits.ledgerPerSecond, now);
  const tunnel = d.tunnelSecret ? digest(d.tunnelSecret) : null;

  /** The ledger's word, the last check: counted against the quota, and the total charged, only when accepted. */
  const admit: Admit = async (key) => {
    if (!ledgerRate.take())
      return keyedFail(429, "rate_limited", "Too many requests: try again", { "retry-after": "1" });
    const use = await d.ledger(key.hash, key.keyId);
    if (!use.ok && use.reason !== "quota")
      return use.reason === "unknown"
        ? keyedFail(401, "invalid_key", "This key is not valid")
        : keyedFail(503, "keys_unavailable", "Keys cannot be checked right now: try again later", {
            "retry-after": "30",
          });
    const headers = {
      ...{ "x-brot-key-id": use.keyId, "x-brot-quota-limit": String(use.quota) },
      "x-brot-quota-used": String(use.used),
    };
    if (!use.ok)
      return keyedFail(429, "quota_exhausted", "This key's quota for the UTC day is used", {
        ...headers,
        "retry-after": String(toNextUtcDay(Math.floor(now() / 1_000))),
      });
    total.take("all"); // after the ledger accepted the key: an invalid key never spends the total
    return headers;
  };
  const prepare = createPrepareRoute({ store: d.store, prepare: d.prepare, limits, now, admit });

  async function handle(request: Request, url: URL, peer: string | null): Promise<Response> {
    if (tunnel && !timingSafeEqual(digest(request.headers.get("x-brot-tunnel") ?? ""), tunnel))
      return keyedFail(403, "not_tunnel", "this route is reached through brot.markets only");
    const address = clientAddressOf(peer, request.headers.get("cf-connecting-ip"), d.trustCf ?? false);
    if (address === null) return keyedFail(400, "no_client", "the client's address could not be read");
    const [own, net] = [clientKeyOf(address, salt), clientKeyOf(networkOf(address), salt)];
    if (!addresses.can(own) || !networks.can(net) || !addresses.take(own) || !networks.take(net))
      return keyedFail(429, "rate_limited", "Too many requests: try again later", LIMITED);
    const key = presentedKey(request.headers.get("authorization"));
    if (key === null)
      return preAuth.take("all")
        ? keyedFail(401, "missing_key", "Send your key as Authorization: Bearer <key>")
        : keyedFail(429, "rate_limited", "Too many requests: try again later", LIMITED);
    if (!keys.take(clientKeyOf(key.hash, salt)))
      return keyedFail(429, "rate_limited", "Too many requests for this key: try again later", LIMITED);
    if (!total.can("all")) return keyedFail(429, "rate_limited", "Too many requests: try again later", LIMITED);
    const path = url.pathname.slice(KEYED_PREFIX.length);
    if (path === "/joins/prepare") return prepare(request, key);
    const read = keyedReadOf(path);
    if (read === null) return keyedFail(404, "not_found", "no such keyed route");
    if (request.method !== "GET" && request.method !== "HEAD") return keyedFail(405, "method_not_allowed", "GET only");
    const snap = d.store.current();
    const refused = checkRead(read, url, snap);
    if (refused) return refused;
    const admitted = await admit(key);
    if (admitted instanceof Response) return admitted;
    return keyedRead(read, url, snap, d.labels, admitted);
  }

  return async function keyed(request, url, peer) {
    try {
      return await handle(request, url, peer);
    } catch {
      return keyedFail(500, "internal", "the request could not be answered");
    }
  };
}
