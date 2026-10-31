/**
 * Purpose: the keyed join preparation's bounds (Sprint 38): a campaign not in the snapshot is 404 before any RPC; the
 *          limits per key and in total; the gate on preparations in flight (503 `busy`), the time bound (504) and a
 *          failure's sentence without its cause (502). Filter: `bun test services/api -t "keyed join, bounded"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";

import { json, post, ready, TERMS } from "./keyed-join-kit";
import { fakeLedger, KEY, keyedApi, minute, SMALL } from "./keyed-kit";

describe("keyed join, bounded", () => {
  test("a campaign not in the snapshot is 404 before any RPC", async () => {
    let calls = 0;
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async (t) => (calls++, ready(t.wallet)),
    });
    expect((await post(api, { ...TERMS, campaign: `${"1".repeat(31)}Z` })).status).toBe(404);
    expect(calls).toBe(0);
  });

  test("preparations are limited per key and in total", async () => {
    const f = fakeLedger({ [KEY("a")]: 100 });
    const perKey = keyedApi({
      ledger: f.ledger,
      prepare: async (t) => ready(t.wallet),
      limits: { ...SMALL, joinsPerKey: minute(1) },
    });
    expect((await post(perKey, TERMS)).status).toBe(200);
    const second = await post(perKey, TERMS);
    expect([second.status, (await json(second)).error.code]).toEqual([429, "rate_limited"]);
    const total = keyedApi({
      ledger: f.ledger,
      prepare: async (t) => ready(t.wallet),
      limits: { ...SMALL, joinsTotal: minute(1) },
    });
    expect((await post(total, TERMS)).status).toBe(200);
    expect((await post(total, TERMS)).status).toBe(429);
  });

  test("the gate, the time bound, and a failure without its cause", async () => {
    let release: () => void = () => {};
    const hang = new Promise<void>((done) => (release = done));
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async (t) => (await hang, ready(t.wallet)),
    });
    const first = [post(api, TERMS), post(api, TERMS)]; // the gate holds two (SMALL)
    await Bun.sleep(10);
    const busy = await post(api, TERMS);
    expect([busy.status, (await json(busy)).error.code, busy.headers.get("retry-after")]).toEqual([503, "busy", "2"]);
    release();
    expect((await Promise.all(first)).map((r) => r.status)).toEqual([200, 200]);
    const slow = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: () => new Promise(() => {}),
      limits: { ...SMALL, joinTimeoutMs: 50 },
    });
    expect((await json(await post(slow, TERMS))).error.code).toBe("prepare_timeout");
    const broken = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async () => Promise.reject(new Error("https://rpc.example/?api-key=placeholder failed")),
    });
    const text = await (await post(broken, TERMS)).text();
    expect(JSON.parse(text).error).toEqual({
      code: "prepare_failed",
      message: "the join could not be prepared from the chain right now",
    });
    expect(text).not.toContain("rpc.example");
  });
});
