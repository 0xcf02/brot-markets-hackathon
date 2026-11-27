/**
 * Purpose: `GET /api/v1/icons/<mint>` through the read API (Sprint 43 §7.2, item 1): forwarded as GET or HEAD to the icon
 *          service on loopback (`API_ICONS_URL`, services/icons), so on v5.brot.markets a token's picture comes from the
 *          site's own origin and the site's `img-src 'self'` stays as it is. Only three request headers leave:
 *          `if-none-match`, and the opaque salted keys of the client's address and of its /24 or /48 (`x-brot-client`,
 *          `x-brot-network`, client-key.ts) that the icon service counts its limits by; no cookie, no address. As on
 *          the Crumbs routes, `cf-connecting-ip` is trusted only on a request carrying the tunnel's secret header when
 *          one is set (the security review, L1). Since the hardening of 2026-11-17 a request with no client to trust
 *          (`trustedClientOf`: a loopback peer without that header, as every visitor was before Cloudflare's rule
 *          covered `/api/v1/`) sends no key at all, and the icon service counts it by its global limits alone, where
 *          before every visitor shared the loopback address's one per-client bucket of six a minute. The answer
 *          keeps its status, body (at most 512 KiB), `content-type`, `cache-control` and `etag`, and the API sets
 *          `nosniff`, `Content-Security-Policy: default-src 'none'` and its CORS; nothing else of it comes back.
 *          Failures answer in the API's error shape, never with the service's URL: 504 `icons_timeout` after 15 s (a
 *          fetch takes up to 4 s of RPC and 10 s of fetching), 503 `icons_unavailable`, 502 `icons_too_large`.
 *          Since 0.3.0 (§7.4), `GET /api/v1/tokens` takes the same way: the token list the icon service builds, whole
 *          (at most 512 KiB), filtered in the browser.
 * Version: 0.4.0 (2026-11-17: no key without a trusted client; 0.3.0, the token list's route; 0.2.0, the security
 *          review: the network key, the tunnel's secret, 15 s; 0.1.0, the proxy)
 * Sprint:  43 (the token beside its ticker); security hardening, 2026-11-17
 */
import { randomBytes } from "node:crypto";

import { clientKeyOf, networkOf, trustedClientOf } from "./client-key";
import { capped, NO_BODY } from "./indexer-proxy";

export const ICONS_ROUTE = /^\/api\/v1\/(icons\/[1-9A-HJ-NP-Za-km-z]{32,44}|tokens)$/;
export const ICONS_TIMEOUT_MS = 15_000;
export const ICONS_MAX_BYTES = 512 * 1_024;
const KEPT = ["content-type", "cache-control", "etag"] as const;

export type IconsProxy = (request: Request, url: URL, peer: string | null, cors: string) => Promise<Response>;
export type IconsProxyOptions = {
  trustCf?: boolean;
  /** The value Cloudflare sets as `x-brot-tunnel`; with it, `cf-connecting-ip` is trusted only beside that header. */
  tunnelSecret?: string | null;
  salt?: Uint8Array;
  timeoutMs?: number;
};

const failure = (status: number, code: string, message: string, cors: string) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": cors, "cache-control": "no-store" },
  });

/** Forwards to the icon service at `base` (a loopback URL), or answers 503 when `base` is null (`off`). */
export function createIconsProxy(base: string | null, o: IconsProxyOptions = {}): IconsProxy {
  const salt = o.salt ?? randomBytes(32);
  const timeoutMs = o.timeoutMs ?? ICONS_TIMEOUT_MS;
  return async (request, url, peer, cors) => {
    if (base === null) return failure(503, "icons_unavailable", "icons are not served from here", cors);
    if (url.search) return failure(400, "bad_query", "this route takes no parameters", cors);
    const headers: Record<string, string> = {};
    const address = trustedClientOf(request, peer, o);
    if (address !== null) {
      headers["x-brot-client"] = clientKeyOf(address, salt);
      headers["x-brot-network"] = clientKeyOf(networkOf(address), salt);
    }
    const etag = request.headers.get("if-none-match");
    if (etag !== null && etag.length <= 80) headers["if-none-match"] = etag;
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const answer = await fetch(new URL(url.pathname, base), {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers,
        redirect: "manual",
        signal,
      });
      if (answer.status < 200 || answer.status > 599) throw new Error("not an answer");
      const head = request.method === "HEAD";
      if (head) await answer.body?.cancel();
      const body = head ? null : await capped(answer, ICONS_MAX_BYTES);
      if (!head && body === null) return failure(502, "icons_too_large", "the answer is too large", cors);
      const out = new Headers({
        "access-control-allow-origin": cors,
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      });
      for (const name of KEPT) {
        const value = answer.headers.get(name);
        if (value !== null) out.set(name, value);
      }
      return new Response(NO_BODY.has(answer.status) ? null : body, { status: answer.status, headers: out });
    } catch {
      return signal.aborted
        ? failure(504, "icons_timeout", "the icon service did not answer in time", cors)
        : failure(503, "icons_unavailable", "the icon service could not be reached", cors);
    }
  };
}
