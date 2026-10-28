/**
 * Purpose: the Crumbs routes through the read API (V5-PROGRAM-SPEC 1.0 §9.3, a wallet's Crumbs visible to its owner
 *          only; Sprint 32's privacy review; Sprint 34): `POST /api/v1/crumbs/challenge`, `/balance` and `/redeem`,
 *          forwarded to the ledger's loopback port (`API_LEDGER_URL`, `off` by default: 503 `ledger_unavailable`) at
 *          `/v1/crumbs/<route>`, with exactly two request headers: `content-type: application/json` and
 *          `x-brot-client`, the salted key of the connection's address (client-key.ts), never a header the browser
 *          sent; no cookie, authorization, forwarded address or other header leaves. Each client key is limited first
 *          (client-limit.ts: 429 `rate_limited`); a body over 4 KB is refused by its declared length and by what
 *          arrives (413 `too_large`). The ledger's status, body, `content-type` and `cache-control` come back with the
 *          API's CORS; failures answer in the API's shape, never with the ledger's URL or a stack: 504
 *          `ledger_timeout` after 2.5 s, 503 `ledger_unavailable`, 502 `ledger_too_large` over 64 KB. Nothing is
 *          logged or kept but the limiter's salted keys, each for its minute: no wallet, address, key or body.
 * Version: 0.1.0
 * Sprint:  34 (the site on v5: Crumbs through the read API)
 */
import { randomBytes } from "node:crypto";

import { clientAddressOf, clientKeyOf } from "./client-key";
import { CLIENT_LIMIT, createClientLimiter, type ClientLimit } from "./client-limit";
import { capped } from "./indexer-proxy";

export const CRUMBS_ROUTE = /^\/api\/v1\/crumbs\/(challenge|balance|redeem)$/;
export const LEDGER_TIMEOUT_MS = 2_500;
export const MAX_REQUEST_BYTES = 4_096;
export const MAX_ANSWER_BYTES = 65_536;
/** The only headers of the ledger's answer that come back. */
const KEPT = ["content-type", "cache-control"] as const;

export type CrumbsProxy = (request: Request, route: string, peer: string | null, cors: string) => Promise<Response>;

export type CrumbsProxyOptions = {
  /** Read the client's address from `cf-connecting-ip` when the peer is loopback (`API_TRUST_CF_CONNECTING_IP`). */
  trustCf?: boolean;
  timeoutMs?: number;
  limit?: ClientLimit;
  now?: () => number;
  /** The HMAC salt; random per process unless a test sets it. */
  salt?: Uint8Array;
};

const failure = (status: number, code: string, message: string, cors: string) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": cors, "cache-control": "no-store" },
  });

/** The answer to a CORS preflight of a Crumbs route. */
export const crumbsPreflight = (cors: string) =>
  new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": cors,
      "access-control-allow-methods": "POST",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "600",
    },
  });

/** Forwards to the ledger at `base` (a loopback URL), or answers 503 for every route when `base` is null (`off`). */
export function createCrumbsProxy(base: string | null, o: CrumbsProxyOptions = {}): CrumbsProxy {
  const timeoutMs = o.timeoutMs ?? LEDGER_TIMEOUT_MS;
  const salt = o.salt ?? randomBytes(32);
  const limiter = createClientLimiter(o.limit ?? CLIENT_LIMIT, o.now);
  return async (request, route, peer, cors) => {
    if (base === null) return failure(503, "ledger_unavailable", "Crumbs cannot be read from here right now", cors);
    const address = clientAddressOf(peer, request.headers.get("cf-connecting-ip"), o.trustCf ?? false);
    if (address === null) return failure(400, "no_client", "the client's address could not be read", cors);
    const key = clientKeyOf(address, salt);
    if (!limiter.take(key)) return failure(429, "rate_limited", "Too many requests: try again later", cors);
    const body = await capped(request, MAX_REQUEST_BYTES);
    if (body === null) return failure(413, "too_large", "At most 4 KB", cors);
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const answer = await fetch(new URL(`/v1/crumbs/${route}`, base), {
        method: "POST",
        headers: { "content-type": "application/json", "x-brot-client": key },
        body,
        redirect: "manual",
        signal,
      });
      if (answer.status < 200 || answer.status > 599) throw new Error("not an answer");
      const kept = await capped(answer, MAX_ANSWER_BYTES);
      if (kept === null) return failure(502, "ledger_too_large", "the ledger's answer is too large", cors);
      const headers = new Headers({ "access-control-allow-origin": cors });
      for (const name of KEPT) {
        const value = answer.headers.get(name);
        if (value !== null) headers.set(name, value);
      }
      return new Response(answer.status === 204 ? null : kept, { status: answer.status, headers });
    } catch {
      return signal.aborted
        ? failure(504, "ledger_timeout", "the ledger did not answer in time", cors)
        : failure(503, "ledger_unavailable", "the ledger could not be reached", cors);
    }
  };
}
