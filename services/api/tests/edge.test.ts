/**
 * Purpose: the read API's front door (src/edge.ts; security hardening, 2026-11-17) over the real routes: each route's
 *          cache policy on a 200 and `no-store` kept on every error, so a browser can only cache what the site may see
 *          a few seconds late; the rate limit before every route (a trusted visitor's flood refused with 429 and
 *          Retry-After, health still answered, another visitor untouched), a throw in the gate a bare 500; and the
 *          settings: the defaults and the environment's positive whole numbers only.
 *          Filter: `bun test services/api -t "front door"`.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";

import { loadApiConfig } from "../src/config";
import { cachePolicyOf, createEdge } from "../src/edge";
import { INDEXER_CACHE } from "../src/indexer-cache";
import { createHandler } from "../src/routes";
import { createStore } from "../src/store";
import { createVisitorGate, GATE, type VisitorGate } from "../src/visitor-gate";

const CORS = "https://v5.brot.markets";
const SECRET = "s".repeat(32);
const A = "So11111111111111111111111111111111111111112";
const names = { names: () => [], feeds: () => [], lastError: () => null, refresh: () => {} };

function door(gate: VisitorGate) {
  const handle = createHandler(createStore({} as Parameters<typeof createStore>[0]), {
    corsOrigin: CORS,
    cluster: "devnet",
    names,
    indexer: async () =>
      new Response("{}", { headers: { "content-type": "application/json", "cache-control": "public, s-maxage=5" } }),
  });
  return createEdge(gate, handle, CORS);
}

const openGate: VisitorGate = { check: () => null, sweep: () => {}, size: () => 0 };
const get = (serve: ReturnType<typeof door>, path: string, headers: Record<string, string> = {}) =>
  serve(new Request(`http://127.0.0.1${path}`, { headers }), "127.0.0.1");

describe("front door", () => {
  test("each route's cache policy on a 200; no-store kept on every error", async () => {
    expect(cachePolicyOf("/api/v1/health")).toBe("no-store");
    for (const path of ["/api/v1/campaigns", `/api/v1/campaigns/${A}`, "/api/v1/leaderboard", "/api/v1/price"])
      expect([path, cachePolicyOf(path)]).toEqual([path, "public, max-age=0, s-maxage=5"]);
    expect(cachePolicyOf(`/api/v1/feeds/${A}/history`)).toBe("public, max-age=15");
    expect(cachePolicyOf(`/api/v1/wins/${"1".repeat(88)}.0.1`)).toBe("public, max-age=60");
    for (const path of [`/api/v1/campaigns/${A}/activity`, `/api/v1/wallets/${A}/entries`, "/api/v1/crumbs/balance"])
      expect([path, cachePolicyOf(path)]).toEqual([path, null]);
    const serve = door(openGate);
    const namesAnswer = await get(serve, "/api/v1/names");
    expect([namesAnswer.status, namesAnswer.headers.get("cache-control")]).toEqual([200, "public, max-age=60"]);
    expect(namesAnswer.headers.get("access-control-allow-origin")).toBe(CORS);
    expect(await namesAnswer.json()).toEqual({ chain_time: null, names: [], feeds: [] });
    const history = await get(serve, `/api/v1/feeds/${A}/history?range=24h`);
    expect(history.headers.get("cache-control")).toBe("public, max-age=15");
    const activity = await get(serve, `/api/v1/campaigns/${A}/activity`);
    expect(activity.headers.get("cache-control")).toBe("public, s-maxage=5"); // the indexer's own
    for (const path of ["/api/v1/health", "/api/v1/campaigns", "/api/v1/price", "/api/v1/nowhere"]) {
      const failed = await get(serve, path); // no snapshot, no price yet: 503s; 404
      expect([path, failed.status >= 400, failed.headers.get("cache-control")]).toEqual([path, true, "no-store"]);
    }
  });

  test("the rate limit before every route: a trusted flood refused, health answered, another visitor untouched", async () => {
    const gate = createVisitorGate({
      settings: { ...GATE, ratePerSecond: 1, burst: 3 },
      trustCf: true,
      tunnelSecret: SECRET,
      cors: CORS,
      now: () => 1_000,
    });
    const serve = door(gate);
    const as = (ip: string) => ({ "cf-connecting-ip": ip, "x-brot-tunnel": SECRET });
    const statuses = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await get(serve, "/api/v1/names", as("203.0.113.9"))).status);
    expect(statuses).toEqual([200, 200, 200, 429, 429]);
    const refused = await get(serve, "/api/v1/names", as("203.0.113.9"));
    expect([refused.headers.get("retry-after"), ((await refused.json()) as { error: { code: string } }).error.code]).toEqual(["1", "rate_limited"]);
    expect((await get(serve, "/api/v1/health", as("203.0.113.9"))).status).not.toBe(429); // never counted
    expect((await get(serve, "/api/v1/names", as("198.51.100.7"))).status).toBe(200);
    const broken = createEdge(
      {
        check: () => {
          throw new Error("at /srv/brot");
        },
        sweep: () => {},
        size: () => 0,
      },
      async () => new Response("never"),
      CORS,
    );
    const crashed = await broken(new Request("http://127.0.0.1/api/v1/names"), null);
    const text = await crashed.text();
    expect([crashed.status, text.includes("/srv"), crashed.headers.get("cache-control")]).toEqual([
      500,
      false,
      "no-store",
    ]);
  });

  test("the settings: the defaults, and the environment's positive whole numbers only", () => {
    const base = { API_RPC_URL: "https://rpc.example.test" };
    const config = loadApiConfig(base);
    expect([config.gate, config.indexerCacheMs]).toEqual([GATE, INDEXER_CACHE.ttlMs]);
    const set = loadApiConfig({
      ...base,
      API_RATE_PER_SECOND: "9",
      API_BURST: "90",
      API_UNTRUSTED_RATE_PER_SECOND: "300",
      API_UNTRUSTED_BURST: "3000",
      API_INDEXER_CACHE_MS: "500",
    });
    expect([set.gate.ratePerSecond, set.gate.burst, set.gate.untrustedPerSecond, set.gate.untrustedBurst]).toEqual([
      9, 90, 300, 3_000,
    ]);
    expect(set.indexerCacheMs).toBe(500);
    for (const bad of ["0", "-5", "2.5", "fast"])
      expect(() => loadApiConfig({ ...base, API_BURST: bad })).toThrow("API_BURST");
  });
});
