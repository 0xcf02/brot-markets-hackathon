/**
 * Purpose: the read API forwards the indexer's closed-campaigns route (2026-11-12), no cluster: `/api/v1/closed-campaigns`
 *          is matched as an indexer route (and no look-alike is), and a request to it reaches the indexer on loopback
 *          with its path and query unchanged and comes back as the indexer answered, with the API's own CORS; with the
 *          forwarding off it answers 503, never a made-up empty list. The API adds a route and changes none (TP §6).
 * Version: 0.0.1
 * Sprint:  08 (indexer and API, hackathon MVP), the closed campaigns' history
 */
import { afterAll, describe, expect, test } from "bun:test";

import { createIndexerProxy, isIndexerRoute } from "../src/indexer-proxy";
import { createHandler } from "../src/routes";
import { createStore } from "../src/store";

const seen: string[] = [];
const indexer = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (request) => {
    const url = new URL(request.url);
    seen.push(`${url.pathname}${url.search}`);
    return new Response(
      JSON.stringify({ as_of_slot: "9", chain_time: null, total: 0, offset: 0, limit: 100, items: [] }),
      {
        headers: { "content-type": "application/json", "cache-control": "public, max-age=0, s-maxage=5" },
      },
    );
  },
});
afterAll(() => indexer.stop(true));

const store = createStore({} as never);
const CORS = "https://v5.brot.markets";
const handler = (base: string | null) =>
  createHandler(store, { corsOrigin: CORS, cluster: "devnet", indexer: createIndexerProxy(base) });
const ask = (h: ReturnType<typeof handler>, path: string, method = "GET") =>
  h(new Request(`http://127.0.0.1:4220${path}`, { method }));

describe("the read API and the closed campaigns", () => {
  test("only the exact path is an indexer route", () => {
    expect(isIndexerRoute("/api/v1/closed-campaigns")).toBe(true);
    for (const path of [
      "/api/v1/closed-campaigns/",
      "/api/v1/closed",
      "/api/v1/closed-campaigns/x",
      "/api/v1/campaigns/closed",
    ])
      expect(isIndexerRoute(path)).toBe(false);
  });

  test("a request reaches the indexer with its query unchanged and the answer comes back with the API's CORS", async () => {
    const answer = await ask(
      handler(`http://127.0.0.1:${indexer.port}`),
      "/api/v1/closed-campaigns?campaign=abc&limit=5",
    );
    expect(answer.status).toBe(200);
    expect(seen).toEqual(["/api/v1/closed-campaigns?campaign=abc&limit=5"]);
    expect(answer.headers.get("access-control-allow-origin")).toBe(CORS);
    expect(await answer.json()).toMatchObject({ as_of_slot: "9", items: [] });
  });

  test("HEAD is allowed and a POST is refused", async () => {
    const h = handler(`http://127.0.0.1:${indexer.port}`);
    expect((await ask(h, "/api/v1/closed-campaigns", "HEAD")).status).toBe(200);
    expect((await ask(h, "/api/v1/closed-campaigns", "POST")).status).toBe(405);
  });

  test("with the forwarding off it is a 503 in the API's error shape", async () => {
    const answer = await ask(handler(null), "/api/v1/closed-campaigns");
    expect([answer.status, ((await answer.json()) as { error: { code: string } }).error.code]).toEqual([
      503,
      "indexer_unavailable",
    ]);
  });
});
