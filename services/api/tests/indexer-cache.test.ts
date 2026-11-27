/**
 * Purpose: the read API's micro-cache in front of the indexer's routes (src/indexer-cache.ts; security hardening,
 *          2026-11-17), against a stub indexer on loopback: one path and query answered 200 reaches the indexer once
 *          within its life and again after it; identical requests in flight share one call, whatever its status; a
 *          query is part of the key; HEAD, a 404 and a failure are never kept; the entries and bytes stay under their
 *          bounds, the oldest dropped first; a cached answer keeps the indexer's headers and the API's CORS; the
 *          tunnel's header, the visitor's address and a cookie never reach the indexer (`accept` alone does).
 *          Filter: `bun test services/api -t "indexer cache"`.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { afterEach, describe, expect, test } from "bun:test";

import { cachedIndexer } from "../src/indexer-cache";
import { createIndexerProxy } from "../src/indexer-proxy";

const WALLET = "So11111111111111111111111111111111111111112";
let stub: ReturnType<typeof Bun.serve> | null = null;
afterEach(() => {
  stub?.stop(true);
  stub = null;
});

function serveStub(answer: (url: URL) => Response | Promise<Response>) {
  const seen: string[] = [];
  const headers: string[][] = [];
  stub = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (r) => {
      const url = new URL(r.url);
      seen.push(`${r.method} ${url.pathname}${url.search}`);
      headers.push([...r.headers.keys()]);
      return answer(url);
    },
  });
  return { seen, headers, base: `http://127.0.0.1:${stub.port}` };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "public, max-age=0, s-maxage=5" },
  });

const VISITOR = { "x-brot-tunnel": "s".repeat(32), "cf-connecting-ip": "203.0.113.9", cookie: "s=1" };
const ask = (proxy: ReturnType<typeof cachedIndexer>, path: string, method = "GET") => {
  const headers = { ...VISITOR, accept: "application/json" };
  const request = new Request(`http://127.0.0.1${path}`, { method, headers });
  return proxy(request, new URL(request.url), "https://v5.brot.markets");
};

describe("indexer cache", () => {
  test("one answer within its life, a new one after it; a query is part of the key", async () => {
    let n = 0;
    const { seen, base } = serveStub(() => json({ n: ++n }));
    const clock = { t: 1_000 };
    const proxy = cachedIndexer(createIndexerProxy(base), { ttlMs: 2_000, now: () => clock.t });
    const path = `/api/v1/wallets/${WALLET}/entries`;
    const first = await ask(proxy, path);
    expect([first.status, await first.json()]).toEqual([200, { n: 1 }]);
    expect(first.headers.get("access-control-allow-origin")).toBe("https://v5.brot.markets");
    clock.t += 1_999;
    const again = await ask(proxy, path);
    expect([await again.json(), again.headers.get("cache-control")]).toEqual([
      { n: 1 },
      "public, max-age=0, s-maxage=5",
    ]);
    expect(await (await ask(proxy, `${path}?limit=5`)).json()).toEqual({ n: 2 });
    clock.t += 1;
    expect(await (await ask(proxy, path)).json()).toEqual({ n: 3 });
    expect(seen).toEqual([`GET ${path}`, `GET ${path}?limit=5`, `GET ${path}`]);
  });

  test("the tunnel's header on every /api/v1 path never reaches the indexer, nor the address or a cookie", async () => {
    const { headers, base } = serveStub(() => json({}));
    await ask(cachedIndexer(createIndexerProxy(base)), "/api/v1/activity");
    const sent = headers[0].filter((h) => !["host", "user-agent", "accept-encoding", "connection"].includes(h));
    expect(sent).toEqual(["accept"]);
  });

  test("identical requests in flight share one call, whatever its status", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const { seen, base } = serveStub(async () => (await gate, json({ error: { code: "not_found" } }, 404)));
    const proxy = cachedIndexer(createIndexerProxy(base));
    const path = "/api/v1/campaigns/So11111111111111111111111111111111111111112/activity";
    const waiting = Array.from({ length: 25 }, () => ask(proxy, path));
    await Bun.sleep(30);
    release();
    const answers = await Promise.all(waiting);
    expect(answers.map((a) => a.status)).toEqual(Array(25).fill(404));
    expect(((await answers[24].json()) as { error: { code: string } }).error.code).toBe("not_found");
    expect(seen).toHaveLength(1);
    await ask(proxy, path); // a 404 is never kept
    expect([seen.length, proxy.size()]).toEqual([2, 0]);
  });

  test("HEAD and a failure pass uncached", async () => {
    let n = 0;
    const { seen, base } = serveStub(() => (++n === 2 ? json({ error: { code: "internal" } }, 500) : json({ n })));
    const proxy = cachedIndexer(createIndexerProxy(base));
    expect((await ask(proxy, "/api/v1/activity", "HEAD")).status).toBe(200);
    expect((await ask(proxy, "/api/v1/activity")).status).toBe(500);
    expect((await ask(proxy, "/api/v1/activity")).status).toBe(200);
    expect((await ask(proxy, "/api/v1/activity")).status).toBe(200); // now kept
    expect(seen).toEqual(["HEAD /api/v1/activity", "GET /api/v1/activity", "GET /api/v1/activity"]);
    const down = cachedIndexer(createIndexerProxy("http://127.0.0.1:1"));
    expect((await ask(down, "/api/v1/activity")).status).toBe(503);
    expect(down.size()).toBe(0);
  });

  test("bounded: at most so many entries and bytes, the oldest dropped first", async () => {
    const { seen, base } = serveStub((url) => json({ pad: "x".repeat(Number(url.searchParams.get("limit")) * 10) }));
    const proxy = cachedIndexer(createIndexerProxy(base), { maxEntries: 3, maxBytes: 2_000 });
    for (const limit of [1, 2, 3, 4]) await ask(proxy, `/api/v1/activity?limit=${limit}`);
    expect(proxy.size()).toBe(3);
    await ask(proxy, "/api/v1/activity?limit=1"); // the oldest was dropped: asked again
    expect(seen.at(-1)).toBe("GET /api/v1/activity?limit=1");
    await ask(proxy, "/api/v1/activity?limit=100"); // 1,000 bytes and more: older entries leave to make room
    expect(proxy.bytes()).toBeLessThanOrEqual(2_000);
    await ask(proxy, "/api/v1/activity?limit=300"); // larger than every byte allowed: served, never kept
    expect(proxy.bytes()).toBeLessThanOrEqual(2_000);
    const before = seen.length;
    await ask(proxy, "/api/v1/activity?limit=300");
    expect(seen.length).toBe(before + 1);
  });
});
