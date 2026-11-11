/**
 * Purpose: the Crumbs routes through the read API (V5-PROGRAM-SPEC 1.0 §9.3, a wallet's Crumbs visible to its owner
 *          only; Sprint 32's privacy review; Sprint 34): `POST /api/v1/crumbs/challenge`, `/balance` and `/redeem`,
 *          forwarded to the ledger's loopback port (`API_LEDGER_URL`, `off` by default: 503 `ledger_unavailable`) at
 *          `/v1/crumbs/<route>`, with exactly two request headers: `content-type: application/json` and
 *          `x-brot-client`, the salted key of the connection's address (client-key.ts), never a header the browser
 *          sent; no cookie, authorization, forwarded address or other header leaves. With a tunnel secret set, a
 *          request whose `x-brot-tunnel` does not match it is refused (403 `not_tunnel`, compared in constant time)
 *          before `cf-connecting-ip` is read. Each request is limited per client and per network first
 *          (client-limit.ts: 429 `rate_limited`, a refused request counted by neither); a body over 4 KB is refused by
 *          its declared length and by what arrives (413 `too_large`). The ledger's status, body and `content-type`
 *          come back, always with `cache-control: no-store`; failures answer in the API's shape, never with the
 *          ledger's URL or a stack: 504 `ledger_timeout` after 2.5 s, 503 `ledger_unavailable`, 502
 *          `ledger_too_large` over 64 KB. The site and the API share one origin, so these routes send a CORS header
 *          only for a named `API_CORS_ORIGIN`, never for `*` (no other site spends a visitor's limit). Nothing is
 *          logged or kept but the limiters' salted keys, each for its minute: no wallet, address, key or body.
 * Version: 0.2.0 (the review round: the tunnel secret, the network limit, no-store, no `*`, 205 and 304; 0.1.0)
 * Sprint:  34 (the site on v5: Crumbs through the read API)
 */
import { randomBytes, timingSafeEqual } from "node:crypto";

import { clientAddressOf, clientKeyOf, networkOf } from "./client-key";
import { CLIENT_LIMIT, NETWORK_LIMIT, createClientLimiter, type ClientLimit } from "./client-limit";
import { capped, NO_BODY } from "./indexer-proxy";

export const CRUMBS_ROUTE = /^\/api\/v1\/crumbs\/(challenge|balance|redeem)$/;
export const LEDGER_TIMEOUT_MS = 2_500;
export const MAX_REQUEST_BYTES = 4_096;
export const MAX_ANSWER_BYTES = 65_536;

export type CrumbsProxy = (request: Request, route: string, peer: string | null, cors: string) => Promise<Response>;

export type CrumbsProxyOptions = {
  /** Read the client's address from `cf-connecting-ip` when the peer is loopback (`API_TRUST_CF_CONNECTING_IP`). */
  trustCf?: boolean;
  /** The value Cloudflare sets as `x-brot-tunnel` (`API_TUNNEL_SECRET_FILE`); null: the loopback rule alone. */
  tunnelSecret?: string | null;
  timeoutMs?: number;
  limit?: ClientLimit;
  networkLimit?: ClientLimit;
  now?: () => number;
  /** The HMAC salt; random per process unless a test sets it. */
  salt?: Uint8Array;
};

/** The CORS headers of a Crumbs answer: none for `*`, the named origin otherwise. */
const corsOf = (cors: string): Record<string, string> => (cors === "*" ? {} : { "access-control-allow-origin": cors });

/** A Crumbs route's failure in the API's shape, `no-store`, with the Crumbs routes' CORS (routes.ts's 405 and 503 too). */
export const crumbsFailure = (status: number, code: string, message: string, cors: string) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...corsOf(cors) },
  });

/** The answer to a CORS preflight of a Crumbs route: with a named origin only. */
export const crumbsPreflight = (cors: string) =>
  new Response(null, {
    status: 204,
    headers:
      cors === "*"
        ? {}
        : {
            ...corsOf(cors),
            "access-control-allow-methods": "POST",
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "600",
          },
  });

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Forwards to the ledger at `base` (a loopback URL), or answers 503 for every route when `base` is null (`off`). */
export function createCrumbsProxy(base: string | null, o: CrumbsProxyOptions = {}): CrumbsProxy {
  const timeoutMs = o.timeoutMs ?? LEDGER_TIMEOUT_MS;
  const salt = o.salt ?? randomBytes(32);
  const clients = createClientLimiter(o.limit ?? CLIENT_LIMIT, o.now);
  const networks = createClientLimiter(o.networkLimit ?? NETWORK_LIMIT, o.now);
  return async (request, route, peer, cors) => {
    if (base === null)
      return crumbsFailure(503, "ledger_unavailable", "Crumbs cannot be read from here right now", cors);
    if (o.tunnelSecret && !same(request.headers.get("x-brot-tunnel") ?? "", o.tunnelSecret))
      return crumbsFailure(403, "not_tunnel", "this route is reached through the site only", cors);
    const address = clientAddressOf(peer, request.headers.get("cf-connecting-ip"), o.trustCf ?? false);
    if (address === null) return crumbsFailure(400, "no_client", "the client's address could not be read", cors);
    const key = clientKeyOf(address, salt);
    const net = clientKeyOf(networkOf(address), salt);
    if (!clients.can(key) || !networks.can(net) || !clients.take(key) || !networks.take(net))
      return crumbsFailure(429, "rate_limited", "Too many requests: try again later", cors);
    const body = await capped(request, MAX_REQUEST_BYTES);
    if (body === null) return crumbsFailure(413, "too_large", "At most 4 KB", cors);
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
      if (kept === null) return crumbsFailure(502, "ledger_too_large", "the ledger's answer is too large", cors);
      const headers = new Headers({ "cache-control": "no-store", ...corsOf(cors) });
      const type = answer.headers.get("content-type");
      if (type !== null) headers.set("content-type", type);
      return new Response(NO_BODY.has(answer.status) ? null : kept, { status: answer.status, headers });
    } catch {
      return signal.aborted
        ? crumbsFailure(504, "ledger_timeout", "the ledger did not answer in time", cors)
        : crumbsFailure(503, "ledger_unavailable", "the ledger could not be reached", cors);
    }
  };
}
