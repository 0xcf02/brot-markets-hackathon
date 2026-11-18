/**
 * Purpose: a short in-memory cache in front of the indexer's forwarded routes (indexer-proxy.ts; security hardening,
 *          2026-11-17). A GET whose path and query the indexer answered 200 within the last `ttlMs` (2 s by default,
 *          `API_INDEXER_CACHE_MS`) is served from memory, and identical GETs that arrive while one is on its way share
 *          that one answer, whatever its status: a burst of one page (a campaign everyone watches, a loop on one
 *          wallet's entries) reaches the indexer once, where some routes load every matching row before paging
 *          (services/indexer/src/api/wallet-pages.ts, feed-history.ts). Bounded: at most `maxEntries` answers and
 *          `maxBytes` bytes in all, the oldest dropped first, none over the proxy's own 1 MB. HEAD, other statuses and
 *          failures are never kept. It holds the indexer's public answers only (chain data), never a request header
 *          or a client's address, and logs nothing. Pure but for the clock it is given.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import type { IndexerProxy } from "./indexer-proxy";

export type IndexerCacheSettings = { ttlMs: number; maxEntries: number; maxBytes: number };
/** 2 s: the site's fastest poll of these routes is far slower, so a visitor never sees an answer older than it would. */
export const INDEXER_CACHE: IndexerCacheSettings = { ttlMs: 2_000, maxEntries: 512, maxBytes: 16 * 1_048_576 };

type Kept = { until: number; status: number; headers: [string, string][]; body: Uint8Array<ArrayBuffer> };
export type CachedIndexer = IndexerProxy & { size(): number; bytes(): number };

export function cachedIndexer(
  proxy: IndexerProxy,
  o: Partial<IndexerCacheSettings> & { now?: () => number } = {},
): CachedIndexer {
  const s = { ...INDEXER_CACHE, ...o };
  const now = o.now ?? Date.now;
  const kept = new Map<string, Kept>();
  const pending = new Map<string, Promise<Kept>>();
  let bytes = 0;
  const drop = (key: string) => {
    const k = kept.get(key);
    if (k) bytes -= k.body.byteLength;
    kept.delete(key);
  };
  const keep = (key: string, k: Kept) => {
    drop(key);
    if (k.body.byteLength > s.maxBytes) return;
    // Insertion order is age order: expired answers and, when full, the oldest leave from the front.
    for (const [old, e] of kept) {
      if (e.until > now() && kept.size < s.maxEntries && bytes + k.body.byteLength <= s.maxBytes) break;
      drop(old);
    }
    kept.set(key, k);
    bytes += k.body.byteLength;
  };
  const answer = (k: Kept) => new Response(k.body, { status: k.status, headers: k.headers });
  const ask = async (request: Request, url: URL, cors: string): Promise<Kept> => {
    const response = await proxy(request, url, cors);
    const body = new Uint8Array(await response.arrayBuffer());
    return { until: now() + s.ttlMs, status: response.status, headers: [...response.headers], body };
  };
  const cached = async (request: Request, url: URL, cors: string) => {
    if (request.method !== "GET") return proxy(request, url, cors);
    const key = `${url.pathname}${url.search}`;
    const hit = kept.get(key);
    if (hit && hit.until > now()) return answer(hit);
    let wait = pending.get(key);
    if (!wait) {
      wait = ask(request, url, cors).finally(() => pending.delete(key));
      pending.set(key, wait);
      void wait.then((k) => k.status === 200 && keep(key, k)).catch(() => {});
    }
    return answer(await wait);
  };
  return Object.assign(cached, { size: () => kept.size, bytes: () => bytes });
}
