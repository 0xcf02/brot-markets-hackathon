/**
 * Purpose: the read API's front door (security hardening, 2026-11-17): every request meets the rate limit first
 *          (visitor-gate.ts: 429 with Retry-After), then the routes (routes.ts), and a 200 gets the `cache-control` its
 *          route suits. The site fetches every JSON route with `cache: "no-store"` but two (app/, 2026-11-17), so a
 *          browser's cache can only ever hold those two and the pictures, and the live features (the price ticks,
 *          the card readings, the campaign page, the win notification, My entries) read /rpc or no-store routes and
 *          never go stale by it:
 *          - `/api/v1/health`: `no-store`, always (entries are allowed or not by it; cheap, read from memory);
 *          - the snapshot's routes (`/campaigns`, `/campaigns/:address`, `/leaderboard`, `/price`): `public, max-age=0,
 *            s-maxage=5`, as the indexer's own: a browser asks again each time, a shared cache may hold one answer for
 *            5 s of a snapshot taken every 15 s;
 *          - `/names` (a reviewed file): `public, max-age=60`;
 *          - a price account's history (`/feeds/:account/history`, fetched with the browser's default cache every
 *            20 s and on each carousel move): `public, max-age=15`, under the 20 s poll, so the poll is always fresh
 *            and a carousel move back within 15 s costs no request; the chart's live tip comes from /rpc;
 *          - one shared win (`/wins/:key`, settled for good): `public, max-age=60`;
 *          - every other route keeps its own: the indexer's `public, max-age=0, s-maxage=5`, the icon service's
 *            `public, max-age=300`, `no-store` on every error and on the Crumbs and keyed routes.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import type { VisitorGate } from "./visitor-gate";

const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const SNAPSHOT = new RegExp(`^/api/v1/(?:campaigns|campaigns/${ADDRESS}|leaderboard|price)$`);
const HISTORY = new RegExp(`^/api/v1/feeds/${ADDRESS}/history$`);

/** The `cache-control` of a 200 on `path`, or null to keep the route's own. */
export function cachePolicyOf(path: string): string | null {
  if (path === "/api/v1/health") return "no-store";
  if (SNAPSHOT.test(path)) return "public, max-age=0, s-maxage=5";
  if (path === "/api/v1/names") return "public, max-age=60";
  if (HISTORY.test(path)) return "public, max-age=15";
  if (path.startsWith("/api/v1/wins/")) return "public, max-age=60";
  return null;
}

export type Handle = (request: Request, peer: string | null) => Promise<Response>;

/** The gate, then `handle`, then the route's cache policy; a throw in the gate is the API's 500, never a stack. */
export function createEdge(gate: VisitorGate, handle: Handle, cors: string): Handle {
  return async (request, peer) => {
    let refused: Response | null;
    try {
      refused = gate.check(request, peer);
    } catch {
      return new Response(
        JSON.stringify({ error: { code: "internal", message: "the request could not be answered" } }),
        {
          status: 500,
          headers: {
            "content-type": "application/json",
            "access-control-allow-origin": cors,
            "cache-control": "no-store",
          },
        },
      );
    }
    if (refused) return refused;
    const answer = await handle(request, peer);
    const policy = answer.status === 200 ? cachePolicyOf(new URL(request.url).pathname) : null;
    if (policy === null) return answer;
    const headers = new Headers(answer.headers);
    headers.set("cache-control", policy);
    return new Response(answer.body, { status: answer.status, headers });
  };
}
