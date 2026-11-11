/**
 * Purpose: the keyed API switched on (Sprint 38), against a fake ledger: no key, no ledger call; the four reads with the
 *          public DTO, `as_of_slot` and `chain_time`, the key's quota in headers, no CORS and no-store; 400 on an
 *          unknown parameter and on a results state that is not resolved; unknown, revoked and quota-spent keys; fail
 *          closed when the ledger cannot say; the limits per address, per key and in total, a full limiter table never
 *          letting a request through unbounded; the tunnel's header and the client's address. Filter:
 *          `bun test services/api -t "keyed API on"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";

import { createHandler } from "../src/routes";
import { fakeLedger, ID, KEY, keyedApi, minute, OPEN, PAID, SMALL, store } from "./keyed-kit";

const body = async (r: Response) => (await r.json()) as Record<string, any>;

describe("keyed API on", () => {
  test("no key or a malformed one is 401 without asking the ledger", async () => {
    const f = fakeLedger({ [KEY("a")]: 10 });
    const api = keyedApi({ ledger: f.ledger });
    for (const key of [null, "brot_short", `${KEY("a")}x`, KEY("a").toUpperCase()]) {
      const r = await api("/api/v1/keyed/campaigns", { key });
      expect(r.status).toBe(401);
      expect((await body(r)).error.code).toBe("missing_key");
    }
    expect(f.state.calls).toBe(0);
  });

  test("the four reads, from the public DTO, with freshness and the key's quota; no CORS, no-store", async () => {
    const api = keyedApi({ ledger: fakeLedger({ [KEY("a")]: 10 }).ledger });
    const pub = await body(
      await createHandler(store, { corsOrigin: "*", cluster: "devnet" })(
        new Request("http://api.test/api/v1/campaigns"),
      ),
    );
    const list = await api("/api/v1/keyed/campaigns", { key: KEY("a") });
    expect(list.status).toBe(200);
    expect(list.headers.get("access-control-allow-origin")).toBeNull();
    expect(list.headers.get("cache-control")).toBe("no-store");
    expect(list.headers.get("x-brot-key-id")).toBe(ID("a"));
    expect([list.headers.get("x-brot-quota-limit"), list.headers.get("x-brot-quota-used")]).toEqual(["10", "1"]);
    const l = await body(list);
    expect(l).toMatchObject({ as_of_slot: "900", chain_time: "1800050000", total: 2 });
    expect(l.campaigns).toEqual(pub.campaigns);
    const one = await body(await api(`/api/v1/keyed/campaigns/${OPEN}`, { key: KEY("a") }));
    expect(one.campaign).toEqual(pub.campaigns[0]);
    const pools = await body(await api("/api/v1/keyed/pools?state=open", { key: KEY("a") }));
    expect(pools.pools).toEqual([
      expect.objectContaining({
        address: OPEN,
        pool_yes: "3000000000",
        pool_no: "1000000000",
        turbo: pub.campaigns[0].turbo,
      }),
    ]);
    expect(pools.pools[0].sponsors.items).toBeUndefined();
    const schedules = await body(await api("/api/v1/keyed/schedules", { key: KEY("a") }));
    expect(schedules.schedules[1]).toEqual({
      ...{ address: PAID, id: "2", state: "paid" },
      schedule: pub.campaigns[1].schedule,
      review_ends_at: null,
      resolved_at: "1800100500",
    });
    const results = await body(await api("/api/v1/keyed/results", { key: KEY("a") }));
    expect(results.results.map((r: { address: string; outcome: string }) => [r.address, r.outcome])).toEqual([
      [PAID, "Yes"],
    ]);
  });

  test("400 on an unknown parameter or a results state not resolved; 404 and 405 after the key", async () => {
    const api = keyedApi({ ledger: fakeLedger({ [KEY("a")]: 100 }).ledger });
    const code = async (path: string, init = {}) => {
      const r = await api(path, { key: KEY("a"), ...init });
      return [r.status, (await body(r)).error?.code];
    };
    expect(await code("/api/v1/keyed/campaigns?wallet=x")).toEqual([400, "bad_query"]);
    expect(await code("/api/v1/keyed/results?state=open")).toEqual([400, "bad_query"]);
    expect(await code(`/api/v1/keyed/campaigns/${OPEN}?x=1`)).toEqual([400, "bad_query"]);
    expect(await code(`/api/v1/keyed/campaigns/${"1".repeat(31)}Z`)).toEqual([404, "not_found"]);
    expect(await code("/api/v1/keyed/crumbs")).toEqual([404, "not_found"]);
    expect(await code("/api/v1/keyed/campaigns", { method: "POST" })).toEqual([405, "method_not_allowed"]);
    expect(await code("/api/v1/keyed/joins/prepare")).toEqual([405, "method_not_allowed"]);
  });

  test("unknown and revoked keys are 401, a spent quota 429 until the next UTC day, an unknown ledger 503", async () => {
    const f = fakeLedger({ [KEY("a")]: 1, [KEY("b")]: 5 });
    const api = keyedApi({ ledger: f.ledger }, Date.UTC(2027, 0, 15, 23, 0, 0));
    expect((await api("/api/v1/keyed/pools", { key: KEY("c") })).status).toBe(401);
    expect((await api("/api/v1/keyed/pools", { key: KEY("a") })).status).toBe(200);
    const spent = await api("/api/v1/keyed/pools", { key: KEY("a") });
    expect([spent.status, (await body(spent)).error.code]).toEqual([429, "quota_exhausted"]);
    expect(spent.headers.get("retry-after")).toBe("3600");
    f.state.revoked.add(new Bun.CryptoHasher("sha256").update(KEY("b")).digest("hex"));
    expect((await body(await api("/api/v1/keyed/pools", { key: KEY("b") }))).error.code).toBe("invalid_key");
    f.state.down = true;
    const down = await api("/api/v1/keyed/pools", { key: KEY("b") });
    expect([down.status, (await body(down)).error.code]).toEqual([503, "keys_unavailable"]);
  });

  test("limits per address, per key and in total; refused requests reach no ledger", async () => {
    const f = fakeLedger({ [KEY("a")]: 1_000, [KEY("b")]: 1_000 });
    const perAddress = keyedApi({ ledger: f.ledger, limits: { ...SMALL, perAddress: minute(3) } });
    for (let i = 0; i < 3; i += 1)
      expect((await perAddress("/api/v1/keyed/pools", { key: KEY("a") })).status).toBe(200);
    expect((await perAddress("/api/v1/keyed/pools", { key: KEY("b") })).status).toBe(429);
    expect((await perAddress("/api/v1/keyed/pools", { key: KEY("b"), peer: "198.51.100.1" })).status).toBe(200);
    const calls = f.state.calls;
    expect((await perAddress("/api/v1/keyed/pools", { key: KEY("a") })).headers.get("retry-after")).toBe("60");
    expect(f.state.calls).toBe(calls);
    const perKey = keyedApi({ ledger: f.ledger, limits: { ...SMALL, perKey: minute(2) } });
    for (const peer of ["198.51.100.2", "198.51.100.3"])
      expect((await perKey("/api/v1/keyed/pools", { key: KEY("a"), peer })).status).toBe(200);
    expect((await perKey("/api/v1/keyed/pools", { key: KEY("a"), peer: "198.51.100.4" })).status).toBe(429);
    expect((await perKey("/api/v1/keyed/pools", { key: KEY("b"), peer: "198.51.100.4" })).status).toBe(200);
    const total = keyedApi({ ledger: f.ledger, limits: { ...SMALL, total: minute(2) } });
    for (const peer of ["198.51.100.5", "198.51.100.6"])
      expect((await total("/api/v1/keyed/pools", { key: KEY("a"), peer })).status).toBe(200);
    expect((await total("/api/v1/keyed/pools", { key: KEY("b"), peer: "198.51.100.7" })).status).toBe(429);
  });

  test("a full limiter table shares buckets and never lets a request through unbounded", async () => {
    const f = fakeLedger({ [KEY("a")]: 1_000 });
    const api = keyedApi({ ledger: f.ledger, limits: { ...SMALL, perAddress: minute(1, 1, 1) } });
    const statuses = [];
    for (let i = 1; i <= 6; i += 1)
      statuses.push((await api("/api/v1/keyed/pools", { key: KEY("a"), peer: `192.0.2.${i}` })).status);
    expect(statuses).toEqual([200, 200, 429, 429, 429, 429]); // one kept, one overflow bucket of one, then refused
  });

  test("the tunnel's header and the client's address", async () => {
    const f = fakeLedger({ [KEY("a")]: 100 });
    const tunnel = "t".repeat(40);
    const api = keyedApi({ ledger: f.ledger, tunnelSecret: tunnel, trustCf: true });
    expect((await api("/api/v1/keyed/pools", { key: KEY("a"), peer: "127.0.0.1" })).status).toBe(403);
    const through = {
      key: KEY("a"),
      peer: "127.0.0.1",
      headers: { "x-brot-tunnel": tunnel, "cf-connecting-ip": "203.0.113.9" },
    };
    expect((await api("/api/v1/keyed/pools", through)).status).toBe(200);
    const noCf = { ...through, headers: { "x-brot-tunnel": tunnel } };
    expect((await body(await api("/api/v1/keyed/pools", noCf))).error.code).toBe("no_client");
    expect((await keyedApi({ ledger: f.ledger })("/api/v1/keyed/pools", { key: KEY("a"), peer: null })).status).toBe(
      400,
    );
  });
});
