/**
 * Purpose: the keyed API under `/api/v1/keyed` (Sprint 38), mounted by routes.ts only while API_KEYS_ENABLED is `on`.
 *          Each request, in this order, before any work: with a tunnel secret set, refused without Cloudflare's
 *          `x-brot-tunnel` (403 `not_tunnel`, constant time), as the Crumbs routes; the client's address read as
 *          client-key.ts reads it (400 `no_client`), counted per address and in total (429 `rate_limited`); the key
 *          read from `Authorization: Bearer` (401 `missing_key`, no ledger call for a shape that is not a key's); counted
 *          per key (429); then the ledger looks its hash up and counts it against the key's daily quota (401
 *          `invalid_key`, unknown and revoked alike; 429 `quota_exhausted` until the next UTC day; 503
 *          `keys_unavailable` when the ledger cannot say: fail closed). Then the route: GET or HEAD reads (reads.ts),
 *          `POST /joins/prepare` (join.ts) under its own limits per key and in total and a gate on preparations in
 *          flight (503 `busy`), each bounded in time (504 `prepare_timeout`), its body at most 2 KB (413). Every
 *          answer after the ledger carries the key's quota and use today. Nothing is logged or kept but the limiters'
 *          salted keys for their minute: no key, hash, address, wallet or body.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { randomBytes, timingSafeEqual } from "node:crypto";

import { clientAddressOf, clientKeyOf } from "../client-key";
import { createClientLimiter, type ClientLimiter } from "../client-limit";
import { capped } from "../indexer-proxy";
import type { Store } from "../store";
import type { TeamLabels } from "../team-labels";
import { keyedFail, keyedJson, toNextUtcDay } from "./http";
import { BadTerms, MAX_TERMS_BYTES, parseJoinTerms, preparedBody, type Prepare } from "./join";
import { KEYED_PREFIX, presentedKey } from "./key";
import type { KeyLedger } from "./ledger";
import { createGate, KEYED_LIMITS, type KeyedLimits } from "./limits";
import { keyedRead, keyedReadOf } from "./reads";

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

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};
const LIMITED = { "retry-after": "60" };

export function createKeyedHandler(d: KeyedDeps): KeyedHandler {
  const limits = d.limits ?? KEYED_LIMITS;
  const now = d.now ?? Date.now;
  const salt = d.salt ?? randomBytes(32);
  const limiter = (l: KeyedLimits["perKey"]) => createClientLimiter(l, now);
  const [addresses, keys, joinKeys, total, joinsTotal] = [
    ...[limiter(limits.perAddress), limiter(limits.perKey), limiter(limits.joinsPerKey)],
    ...[limiter(limits.total), limiter(limits.joinsTotal)],
  ];
  const gate = createGate(limits.joinsInFlight);
  /** Counts one request under every pair it names, or none of them when any is full. */
  const takeAll = (pairs: [ClientLimiter, string][]) =>
    pairs.every(([l, k]) => l.can(k)) && pairs.every(([l, k]) => l.take(k));

  async function prepare(request: Request, keyId: string, headers: Record<string, string>): Promise<Response> {
    if (
      !takeAll([
        [joinKeys, keyId],
        [joinsTotal, "all"],
      ])
    )
      return keyedFail(429, "rate_limited", "Too many join preparations: try again later", { ...headers, ...LIMITED });
    const body = await capped(request, MAX_TERMS_BYTES);
    if (body === null) return keyedFail(413, "too_large", "At most 2 KB", headers);
    let terms;
    try {
      terms = parseJoinTerms(new TextDecoder().decode(body));
    } catch (error) {
      if (error instanceof BadTerms) return keyedFail(400, "bad_terms", error.message, headers);
      throw error;
    }
    const snap = d.store.current();
    if (snap && !snap.rows.some((r) => r.address === terms.campaign))
      return keyedFail(404, "not_found", "no campaign at that address", headers);
    if (!gate.enter())
      return keyedFail(503, "busy", "Too many preparations at once: try again", { ...headers, "retry-after": "2" });
    const work = d.prepare(terms).finally(() => gate.leave());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((done) => (timer = setTimeout(() => done("late"), limits.joinTimeoutMs)));
    try {
      const prepared = await Promise.race([work, late]);
      if (prepared === "late") return keyedFail(504, "prepare_timeout", "the chain did not answer in time", headers);
      return keyedJson(preparedBody(prepared), 200, headers);
    } catch {
      return keyedFail(502, "prepare_failed", "the join could not be prepared from the chain right now", headers);
    } finally {
      clearTimeout(timer);
      work.catch(() => {}); // a late failure is already answered
    }
  }

  return async function keyed(request, url, peer) {
    if (d.tunnelSecret && !same(request.headers.get("x-brot-tunnel") ?? "", d.tunnelSecret))
      return keyedFail(403, "not_tunnel", "this route is reached through brot.markets only");
    const address = clientAddressOf(peer, request.headers.get("cf-connecting-ip"), d.trustCf ?? false);
    if (address === null) return keyedFail(400, "no_client", "the client's address could not be read");
    if (
      !takeAll([
        [addresses, clientKeyOf(address, salt)],
        [total, "all"],
      ])
    )
      return keyedFail(429, "rate_limited", "Too many requests: try again later", LIMITED);
    const key = presentedKey(request.headers.get("authorization"));
    if (key === null) return keyedFail(401, "missing_key", "Send your key as Authorization: Bearer <key>");
    if (!takeAll([[keys, clientKeyOf(key.hash, salt)]]))
      return keyedFail(429, "rate_limited", "Too many requests for this key: try again later", LIMITED);
    const use = await d.ledger(key.hash, key.keyId);
    if (!use.ok && use.reason !== "quota")
      return use.reason === "unknown"
        ? keyedFail(401, "invalid_key", "This key is not valid")
        : keyedFail(503, "keys_unavailable", "Keys cannot be checked right now: try again later", {
            "retry-after": "30",
          });
    const headers = {
      "x-brot-key-id": use.keyId,
      "x-brot-quota-limit": String(use.quota),
      "x-brot-quota-used": String(use.used),
    };
    if (!use.ok)
      return keyedFail(429, "quota_exhausted", "This key's quota for the UTC day is used", {
        ...headers,
        "retry-after": String(toNextUtcDay(Math.floor(now() / 1_000))),
      });
    const path = url.pathname.slice(KEYED_PREFIX.length);
    if (path === "/joins/prepare") {
      if (request.method !== "POST") return keyedFail(405, "method_not_allowed", "POST only", headers);
      return prepare(request, use.keyId, headers);
    }
    const read = keyedReadOf(path);
    if (read === null) return keyedFail(404, "not_found", "no such keyed route", headers);
    if (request.method !== "GET" && request.method !== "HEAD")
      return keyedFail(405, "method_not_allowed", "GET only", headers);
    return keyedRead(read, url, d.store.current(), d.labels, headers);
  };
}
