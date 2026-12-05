/**
 * Purpose: the indexer's read routes, public through the read API (the founder's routing answer (a), 2026-10-13;
 *          Sprint 08): exactly the routes services/indexer serves (its src/api/routes.ts): `/api/v1/activity`,
 *          `/api/v1/ranking`, `/api/v1/wallets/:address/entries`, `/api/v1/campaigns/:address/activity` and `/chance`,
 *          matched by pattern, forwarded as GET or HEAD to the indexer on loopback (`API_INDEXER_URL`) with the path
 *          and query unchanged and no request header but `accept`: no cookie, authorization or client address leaves.
 *          The indexer's status, body, `content-type` and `cache-control` come back, with the API's own CORS; no other
 *          header of its answer. Failures answer in the API's error shape, never with the indexer's URL or a stack:
 *          504 `indexer_timeout` after 2.5 s, 503 `indexer_unavailable` when the forwarding is off or the indexer
 *          refuses or fails, 502 `indexer_too_large` over 1 MB.
 *          Since Sprint 37, `/api/v1/campaigns/:address/payouts` and `/api/v1/wallets/:address/escrows` (USDC) too.
 *          Since 2026-11-12, `/api/v1/closed-campaigns`: the campaigns `close_campaign` deleted, paid or voided.
 *          Since 2026-11-13, `/api/v1/feeds/:account/history`, a price account's recorded updates for the live chart.
 *          Since 2026-11-16, `/api/v1/wins/:key`, one shared win, for the Victory Screen's link preview.
 *          Since Sprint 47, `/api/v1/campaigns/:address/cake`, a kind 19 opening's Cake. Since Sprint 50, a pot's four
 *          routes: `/api/v1/pots`, `/api/v1/pots/:address`, `/api/v1/wallets/:address/pot-entries` and `/api/v1/pot-wins/:key`.
 * Version: 0.7.0 (Sprint 50: the pot; 0.6.0, Sprint 47: the Cake; 0.5.0, 2026-11-16: the shared win; 0.4.0, 2026-11-12: the closed campaigns; 0.3.0, 2026-11-13: the feed history; 0.2.0, Sprint 37: the USDC routes; 0.1.2, Sprint 34: `capped` and `NO_BODY`)
 * Sprint:  08 (indexer, API, relay and points); 34; 37 (lane s37a); outside the roadmap, 2026-11-12, -13 and -16; 47 (lane qs)
 */

const ADDRESS = "[1-9A-HJ-NP-Za-km-z]{32,44}";

/** The indexer's read routes; addresses as the API's own campaign route matches them. */
export const INDEXER_ROUTES: readonly RegExp[] = [
  /^\/api\/v1\/activity$/,
  /^\/api\/v1\/ranking$/,
  new RegExp(`^/api/v1/wallets/${ADDRESS}/entries$`),
  // Sprint 47: `cake`, a kind 19 opening's Cake from the indexer's stored events.
  new RegExp(`^/api/v1/campaigns/${ADDRESS}/(?:activity|chance|cake)$`),
  // Sprint 37 (USDC): an opening's token payouts and a wallet's escrows; the keeper's `/api/v1/escrows` stays local.
  new RegExp(`^/api/v1/campaigns/${ADDRESS}/payouts$`),
  new RegExp(`^/api/v1/wallets/${ADDRESS}/escrows$`),
  // 2026-11-12: the closed campaigns (their accounts are gone; only the indexer's events still hold them).
  /^\/api\/v1\/closed-campaigns$/,
  // 2026-11-13: a price account's recorded updates, for the site's live chart.
  new RegExp(`^/api/v1/feeds/${ADDRESS}/history$`),
  // 2026-11-16: one shared win, by its settlement (signature, instruction, inner instruction), for the link preview.
  /^\/api\/v1\/wins\/[1-9A-HJ-NP-Za-km-z]{64,88}\.\d{1,3}\.\d{1,3}$/,
  // Sprint 50: a pot's lists and route, a wallet's pot entries and one shared pot win (the indexer's pot-routes.ts).
  /^\/api\/v1\/pots$/,
  new RegExp(`^/api/v1/pots/${ADDRESS}$`),
  new RegExp(`^/api/v1/wallets/${ADDRESS}/pot-entries$`),
  /^\/api\/v1\/pot-wins\/[1-9A-HJ-NP-Za-km-z]{64,88}\.\d{1,3}\.\d{1,3}$/,
];

export const isIndexerRoute = (path: string): boolean => INDEXER_ROUTES.some((route) => route.test(path));

export const INDEXER_TIMEOUT_MS = 2_500;
export const INDEXER_MAX_BYTES = 1_048_576;
/** The only headers of the indexer's answer that come back. */
const KEPT = ["content-type", "cache-control"] as const;
/** Statuses whose answer carries no body. */
export const NO_BODY = new Set([204, 205, 304]);

export type IndexerProxy = (request: Request, url: URL, cors: string) => Promise<Response>;

const failure = (status: number, code: string, message: string, cors: string) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": cors, "cache-control": "no-store" },
  });

/**
 * The body, or `null` once it passes `max` bytes (declared or counted); the timeout's signal covers the reading. Since
 * Sprint 34 also a request's body (crumbs-proxy.ts).
 */
export async function capped(answer: Request | Response, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(answer.headers.get("content-length")) > max) {
    await answer.body?.cancel();
    return null;
  }
  if (!answer.body) return new Uint8Array(0);
  const reader = answer.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const body = new Uint8Array(size);
  parts.reduce((at, part) => (body.set(part, at), at + part.byteLength), 0);
  return body;
}

/** Forwards to the indexer at `base` (a loopback URL), or answers 503 for every route when `base` is null (`off`). */
export function createIndexerProxy(
  base: string | null,
  o: { timeoutMs?: number; maxBytes?: number } = {},
): IndexerProxy {
  const [timeoutMs, maxBytes] = [o.timeoutMs ?? INDEXER_TIMEOUT_MS, o.maxBytes ?? INDEXER_MAX_BYTES];
  return async (request, url, cors) => {
    if (base === null) return failure(503, "indexer_unavailable", "the indexer is not reachable from here", cors);
    const signal = AbortSignal.timeout(timeoutMs);
    const accept = request.headers.get("accept");
    try {
      const answer = await fetch(new URL(`${url.pathname}${url.search}`, base), {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: accept ? { accept } : {},
        redirect: "manual",
        signal,
      });
      if (answer.status < 200 || answer.status > 599) throw new Error("not an answer");
      const head = request.method === "HEAD";
      if (head) await answer.body?.cancel();
      const body = head ? null : await capped(answer, maxBytes);
      if (!head && body === null) return failure(502, "indexer_too_large", "the indexer's answer is too large", cors);
      const headers = new Headers({ "access-control-allow-origin": cors });
      for (const name of KEPT) {
        const value = answer.headers.get(name);
        if (value !== null) headers.set(name, value);
      }
      return new Response(NO_BODY.has(answer.status) ? null : body, { status: answer.status, headers });
    } catch {
      return signal.aborted
        ? failure(504, "indexer_timeout", "the indexer did not answer in time", cors)
        : failure(503, "indexer_unavailable", "the indexer could not be reached", cors);
    }
  };
}
