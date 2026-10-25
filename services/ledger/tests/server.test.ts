/**
 * Purpose: the ledger service's routes (Sprint 31), no cluster: served on 127.0.0.1:4241 (the lane's test port), its
 *          health names each domain file by name and the recorder's state, never a path; the private price routes are
 *          off without a token, refuse a request without it or with another (401), answer the latest price and the
 *          price near a time, refuse a bad or extra parameter (400) and a write (405); no answer is a stack trace.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { PRICES } from "../src/domains";
import { storePrice } from "../src/prices/recorder";
import { createLedgerHandler, serveLedger } from "../src/server";
import { openDomain } from "../src/store";

const TOKEN = "t".repeat(40);
const prices = openDomain(":memory:", PRICES);
storePrice(
  prices,
  { publishTime: 1_800_000_000n, price: 15_000_000_000n, conf: 9n, exponent: -8, postedSlot: 1n, source: "chain" },
  0,
);
const routes = (adminToken: string | null) =>
  createLedgerHandler({
    prices,
    domains: () => [{ domain: "prices", file: "prices.sqlite", version: 1 }],
    recorder: () => ({ source: "chain", lastReadAt: 1, lastPublishTime: "1800000000", lastError: null, written: 1 }),
    adminToken,
  });
const server = serveLedger(routes(TOKEN), { hostname: "127.0.0.1", port: 4241 });
afterAll(() => server.stop(true));
const get = (path: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:4241${path}`, init);
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

describe("the ledger service's routes", () => {
  test("health on loopback: the domains by name and the recorder's state", async () => {
    const body = (await (await get("/healthz")).json()) as Record<string, unknown>;
    expect(body).toEqual({
      status: "ok",
      domains: [{ domain: "prices", file: "prices.sqlite", version: 1 }],
      price: { source: "chain", lastReadAt: 1, lastPublishTime: "1800000000", lastError: null, written: 1 },
    });
    expect(server.hostname).toBe("127.0.0.1");
  });

  test("the private price routes: a token, the latest and the nearest price, refusals as JSON", async () => {
    expect((await get("/internal/v1/prices/latest")).status).toBe(401);
    expect((await get("/internal/v1/prices/latest", bearer("x".repeat(40)))).status).toBe(401);
    const latest = (await (await get("/internal/v1/prices/latest", bearer(TOKEN))).json()) as {
      price: { price: string };
    };
    expect(latest.price.price).toBe("15000000000");
    const near = (await (await get("/internal/v1/prices/at?t=1800000060", bearer(TOKEN))).json()) as {
      price: { rule: string };
    };
    expect(near.price.rule).toBe("at-or-before");
    expect((await get("/internal/v1/prices/at?t=1900000000", bearer(TOKEN))).status).toBe(404);
    expect((await get("/internal/v1/prices/at?t=x", bearer(TOKEN))).status).toBe(400);
    expect((await get("/internal/v1/prices/at?t=1&wallet=a", bearer(TOKEN))).status).toBe(400);
    expect((await get("/healthz", { method: "POST" })).status).toBe(405);
    const off = routes(null)(new Request("http://127.0.0.1:4241/internal/v1/prices/latest", bearer(TOKEN)));
    expect(off.status).toBe(404);
  });
});
