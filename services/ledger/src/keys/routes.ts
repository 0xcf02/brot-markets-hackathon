/**
 * Purpose: the ledger's API-key routes on its loopback port (Sprint 38), mounted by prefix (keys/mount.ts) ahead of the
 *          panel's: the team's, under `/internal/v1/panel/keys/`, behind the panel's own token (LEDGER_PANEL_TOKEN,
 *          compared in constant time; off when none is set), which only the site's server holds: GET `list?as=<the
 *          signed-in wallet>` (every key with its use; the label and contact only for a record signer, panel/views.ts's
 *          role), and POST `issue`, `rotate` and `revoke`, each a request a wallet of LEDGER_RECORD_SIGNERS signed
 *          (keys/request.ts), rate-limited per signer, in total and on every signature check, as the panel's writes
 *          are (panel/http.ts). And the read API's, `POST /v1/keys/use` with `{ hash }` only (no token: loopback, as the
 *          Crumbs routes): the key's id, quota and use today, or 401 `unknown_key` (unknown and revoked alike), or 429
 *          `quota_exhausted`, under a total limit of its own. Errors are `{ error: { code, message } }`, never a stack;
 *          nothing is logged.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { createLimiter } from "../crumbs/challenges";
import { BUSY, bodyOf, fail, json, LIMITER_KEYS, PANEL_LIMITS, TOO_LARGE } from "../panel/http";
import { roleOf } from "../panel/views";
import type { Store } from "../store";
import { issueKey, KeysRefused, revokeKey, rotateKey } from "./book";
import { createKeyRequestVerifier, KeyRequestRefused, type KeyPurpose } from "./request";
import { KEY_HASH } from "./schema";
import { listKeys, useKey } from "./usage";

export const KEYS_PANEL_PREFIX = "/internal/v1/panel/keys/";
export const KEYS_USE_PREFIX = "/v1/keys/";
/** Every `use` together, per second [PROP]: above what the read API's own total lets through (keyed/limits.ts). */
export const USE_PER_SECOND = 200;

export type KeyRouteDeps = {
  store: Store;
  token: string | null;
  signers: readonly string[];
  voucherAuthority: string | null;
  now: () => number;
};

const Answer = z.object({ message: z.string().max(3_000), signature: z.string().max(100) }).strict();
const Use = z.object({ hash: z.string().regex(KEY_HASH) }).strict();
const digest = (text: string) => createHash("sha256").update(text).digest();
const bearer = (header: string | null, token: string) => {
  const given = /^Bearer (\S+)$/.exec(header ?? "")?.[1];
  return given !== undefined && timingSafeEqual(digest(given), digest(token));
};

/** The team's key routes (list, issue, rotate, revoke). */
export function createKeyPanelRoutes(d: KeyRouteDeps) {
  const limiter = createLimiter(d.now, LIMITER_KEYS);
  const verify = createKeyRequestVerifier(d.now);
  const take = (signer: string) =>
    limiter.room(`signer:${signer}`, PANEL_LIMITS.perSigner) &&
    limiter.room("writes", PANEL_LIMITS.writes) &&
    limiter.take(`signer:${signer}`, PANEL_LIMITS.perSigner) &&
    limiter.take("writes", PANEL_LIMITS.writes);

  async function route(request: Request, url: URL): Promise<Response> {
    const path = url.pathname.slice(KEYS_PANEL_PREFIX.length);
    if (path === "list" && request.method === "GET") {
      const keys = [...url.searchParams.keys()];
      const as = url.searchParams.get("as") ?? "";
      if (keys.length !== 1 || keys[0] !== "as" || !isAddress(as))
        return fail(400, "bad_parameter", "as=<the signed-in wallet>, nothing else");
      if (!limiter.take("read:keys", PANEL_LIMITS.read)) return BUSY();
      const signer = roleOf(as, d.signers, d.voucherAuthority) === "signer";
      return json({ role: signer ? "signer" : "viewer", ...listKeys(d.store, signer, d.now()) });
    }
    const act = /^(issue|rotate|revoke)$/.exec(path)?.[1];
    if (act === undefined) return fail(404, "not_found", "No such route");
    if (request.method !== "POST") return fail(405, "method_not_allowed", "POST only");
    const answer = await bodyOf(request, Answer);
    if (answer === "large") return TOO_LARGE();
    if (answer === null) return fail(400, "bad_request", "{ message, signature }, nothing else");
    if (!limiter.take("verify:all", PANEL_LIMITS.verifyAll)) return BUSY();
    const r = await verify(answer, `keys.${act}` as KeyPurpose);
    if (!d.signers.includes(r.wallet)) return fail(403, "not_a_signer", "This wallet may not issue or revoke keys");
    if (!take(r.wallet)) return BUSY();
    const now = d.now();
    if (act === "issue") return json(issueKey(d.store, r, now));
    if (act === "rotate") return json(rotateKey(d.store, r, now));
    return json(revokeKey(d.store, r, now));
  }

  return async function handle(request: Request, url: URL): Promise<Response> {
    if (d.token === null) return fail(404, "not_found", "No such route");
    if (!bearer(request.headers.get("authorization"), d.token))
      return fail(401, "unauthorized", "A team token is required");
    try {
      return await route(request, url);
    } catch (caught) {
      if (caught instanceof KeysRefused) return fail(caught.status, "refused", caught.message);
      if (caught instanceof KeyRequestRefused) return fail(401, "not_verified", "The signed request does not verify");
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}

/** The read API's route: one presented key's hash looked up and counted. */
export function createKeyUseRoute(d: Pick<KeyRouteDeps, "store" | "now">, perSecond = USE_PER_SECOND) {
  let second = -1;
  let count = 0;
  return async function handle(request: Request, url: URL): Promise<Response> {
    if (url.pathname !== `${KEYS_USE_PREFIX}use`) return fail(404, "not_found", "No such route");
    if (request.method !== "POST") return fail(405, "method_not_allowed", "POST only");
    try {
      const body = await bodyOf(request, Use);
      if (body === "large") return TOO_LARGE();
      if (body === null) return fail(400, "bad_request", "{ hash }, nothing else");
      const now = d.now();
      if (now !== second) [second, count] = [now, 0];
      if ((count += 1) > perSecond) return BUSY();
      const use = useKey(d.store, body.hash, now);
      if (use.ok) return json(use);
      if (use.reason === "unknown") return fail(401, "unknown_key", "No active key has this hash");
      return json(
        { error: { code: "quota_exhausted", message: "This key's quota for the UTC day is used" }, ...use },
        429,
      );
    } catch {
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}
