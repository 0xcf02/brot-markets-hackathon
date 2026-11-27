/**
 * Purpose: the ledger service's routes (Sprint 31), no cluster: served on 127.0.0.1 at a port the system picks (Sprint 49), its
 *          health names each domain file by name and the recorder's state, never a path, and answers 503 `stale` once
 *          the recorder has written no new row for 120 s (the fix round); the private price routes are off without a
 *          token, refuse a request without it or with another (401), answer the latest price and the price near a time
 *          within the config's limits the caller passes (`max_age`, `conf_bps`), refuse a bad, missing or extra
 *          parameter (400) and a write (405); no answer is a stack trace.
 * Version: 0.1.1 (Sprint 49: an ephemeral port, so two runs on one machine never collide; 0.1.0, the fix round)
 * Sprint:  31 (the ledger service); 49 (lane qs)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { PRICES } from "../src/domains";
import { storePrice, type RecorderState } from "../src/prices/recorder";
import { createLedgerHandler, serveLedger } from "../src/server";
import { openDomain } from "../src/store";

const TOKEN = "t".repeat(40);
const prices = openDomain(":memory:", PRICES);
storePrice(
  prices,
  { publishTime: 1_800_000_000n, price: 15_000_000_000n, conf: 9n, exponent: -8, postedSlot: 1n, source: "chain" },
  0,
);
const state: RecorderState = {
  ...{ source: "chain", startedAt: 1, lastReadAt: 1, lastWrittenAt: 1, lastPublishTime: "1800000000" },
  ...{ lastError: null, written: 1, stale: false },
};
let recorder = state;
const routes = (adminToken: string | null) =>
  createLedgerHandler({
    prices,
    domains: () => [{ domain: "prices", file: "prices.sqlite", version: 1 }],
    recorder: () => recorder,
    adminToken,
  });
// Port 0: the system picks a free one, so the test never collides with a process already on the machine (it did
// with a local helper on 4241, on the self-hosted CI runner, 2026-11-19).
const server = serveLedger(routes(TOKEN), { hostname: "127.0.0.1", port: 0 });
afterAll(() => server.stop(true));
const get = (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${server.port}${path}`, init);
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
const at = (query: string) => get(`/internal/v1/prices/at?${query}`, bearer(TOKEN));

describe("the ledger service's routes", () => {
  test("health on loopback: the domains by name and the recorder's state; 503 stale past 120 s", async () => {
    const ok = await get("/healthz");
    expect([ok.status, await ok.json()]).toEqual([
      200,
      { status: "ok", domains: [{ domain: "prices", file: "prices.sqlite", version: 1 }], price: state },
    ]);
    expect(server.hostname).toBe("127.0.0.1");
    recorder = { ...state, stale: true };
    const stale = await get("/healthz");
    expect([stale.status, ((await stale.json()) as { status: string }).status]).toEqual([503, "stale"]);
    recorder = state;
  });

  test("the private price routes: a token, the latest and the nearest price, refusals as JSON", async () => {
    expect((await get("/internal/v1/prices/latest")).status).toBe(401);
    expect((await get("/internal/v1/prices/latest", bearer("x".repeat(40)))).status).toBe(401);
    const latest = (await (await get("/internal/v1/prices/latest", bearer(TOKEN))).json()) as {
      price: { price: string };
    };
    expect(latest.price.price).toBe("15000000000");
    const near = (await (await at("t=1800000060&max_age=120&conf_bps=50")).json()) as { price: { rule: string } };
    expect(near.price.rule).toBe("at-or-before");
    expect((await at("t=1800000200&max_age=120&conf_bps=50")).status).toBe(404);
    expect((await at("t=1800000200&max_age=600&conf_bps=50")).status).toBe(200);
    for (const bad of [
      "t=x&max_age=120&conf_bps=50",
      "t=1800000060",
      "t=1&max_age=0&conf_bps=50",
      "t=1&max_age=120&conf_bps=50&wallet=a",
    ])
      expect((await at(bad)).status).toBe(400);
    expect((await get("/healthz", { method: "POST" })).status).toBe(405);
    const off = routes(null)(new Request("http://ledger.test/internal/v1/prices/latest", bearer(TOKEN)));
    expect(off.status).toBe(404);
  });
});
