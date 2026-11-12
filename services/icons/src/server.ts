/**
 * Purpose: the icon service's HTTP answers, on loopback, reached by the public only through the read API's proxy
 *          (services/api/src/icons-proxy.ts) as `GET /api/v1/icons/<mint>` (Sprint 43 §7.2, item 1). GET and HEAD
 *          only. A picture comes with its detected `Content-Type`, `X-Content-Type-Options: nosniff`,
 *          `Content-Security-Policy: default-src 'none'`, an ETag (its SHA-256) answered by 304, and
 *          `Cache-Control: public, max-age=300`: five minutes rather than the plan's day, so a mint the team hides
 *          disappears from browsers and the edge within minutes (answer 5, "at once"); the ETag keeps the refetch to a
 *          304. No icon is a 404 in the API's error shape, cached five minutes, or `no-store` when a limit refused the
 *          fetch, so the next request may try. No cookie, ever. `x-brot-client` and `x-brot-network` are the read API's
 *          opaque keys of the client and its network, each taken only when it looks like one. `/health` answers the
 *          counts by outcome. Since 0.3.0 (§7.4), `GET /api/v1/tokens`: the token list whole (tokens/list.ts), with its
 *          ETag answered by 304 and the same five minutes of cache; 503 `tokens_unavailable` while the list is off or
 *          not yet built. It takes no query: the browser filters it, so what a creator types is never sent.
 * Version: 0.3.0 (the token list; 0.2.0, the security review: the network's key; 0.1.0, the answers)
 * Sprint:  43 (the token beside its ticker)
 */
import { isAddress } from "@solana/kit";

import type { Icons } from "./icons";
import type { TokenLists } from "./tokens/list";

export const ICON_ROUTE = /^\/api\/v1\/icons\/([1-9A-HJ-NP-Za-km-z]{32,44})$/;
export const TOKENS_PATH = "/api/v1/tokens";
export const ICON_CACHE = "public, max-age=300";
const CLIENT_KEY = /^[A-Za-z0-9_-]{32}$/;

const json = (status: number, body: unknown, cache: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache, "x-content-type-options": "nosniff" },
  });
const failure = (status: number, code: string, message: string, cache = "no-store") =>
  json(status, { error: { code, message } }, cache);

function tokensAnswer(request: Request, tokens: TokenLists | null): Response {
  const served = tokens?.current() ?? null;
  if (!served) return failure(503, "tokens_unavailable", "the token list is not served yet");
  const headers = {
    "content-type": "application/json",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'",
    "cache-control": ICON_CACHE,
    etag: served.etag,
  };
  if (request.headers.get("if-none-match") === served.etag) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : served.body, { status: 200, headers });
}

export function createHandler(icons: Icons, tokens: TokenLists | null = null) {
  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") return failure(405, "method_not_allowed", "GET only");
    if (url.pathname === "/health") return json(200, { ok: true, counts: icons.counts() }, "no-store");
    if (url.pathname === TOKENS_PATH) {
      if (url.search) return failure(400, "bad_query", "this route takes no parameters");
      return tokensAnswer(request, tokens);
    }
    const match = url.pathname.match(ICON_ROUTE);
    if (!match || !isAddress(match[1])) return failure(404, "not_found", "no such route");
    if (url.search) return failure(400, "bad_query", "this route takes no parameters");
    const key = (name: string) => {
      const value = request.headers.get(name);
      return value !== null && CLIENT_KEY.test(value) ? value : null;
    };
    const answer = await icons.serve(match[1], { key: key("x-brot-client"), network: key("x-brot-network") });
    if ("none" in answer)
      return failure(404, "no_icon", "no icon for this mint", answer.none === "busy" ? "no-store" : ICON_CACHE);
    const etag = `"${answer.icon.hash}"`;
    const headers = {
      "content-type": answer.icon.type,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
      "cache-control": ICON_CACHE,
      etag,
    };
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : new Blob([answer.icon.bytes as Uint8Array<ArrayBuffer>]), {
      status: 200,
      headers: { ...headers, "content-length": String(answer.icon.bytes.byteLength) },
    });
  };
}
