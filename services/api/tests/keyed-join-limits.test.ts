/**
 * Purpose: the keyed join preparation's bounds (Sprint 38): a campaign not in the snapshot is 404 before any RPC; the
 *          limits per key and in total; the gate on preparations in flight (503 `busy`), the time bound (504) and a
 *          failure's sentence without its cause (502); since the fix round, the bound aborting the RPC calls and
 *          freeing the gate place once, 503 `starting` before the first snapshot, the snapshot's deploy slot passed
 *          (A-8) and `program_upgraded`, and no quota spent by a refused preparation.
 *          Filter: `bun test services/api -t "keyed join, bounded"`.
 * Version: 0.2.0 (the fix round)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";

import { json, post, ready, TERMS } from "./keyed-join-kit";
import { EMPTY, fakeLedger, KEY, keyedApi, minute, SMALL, SNAP, store } from "./keyed-kit";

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

  test("the time bound aborts the RPC calls and frees the gate place exactly once", async () => {
    const signals: AbortSignal[] = [];
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: (_t, o) => (signals.push(o.signal), new Promise(() => {})), // never settles on its own
      limits: { ...SMALL, joinsInFlight: 1, joinTimeoutMs: 30 },
    });
    expect((await json(await post(api, TERMS))).error.code).toBe("prepare_timeout");
    expect(signals[0]!.aborted).toBe(true);
    expect((await json(await post(api, TERMS))).error.code).toBe("prepare_timeout"); // the place came back
    expect(signals[1]!.aborted).toBe(true);
  });

  test("no snapshot yet: 503 starting, never an unchecked campaign; the deploy slot reaches the preparation", async () => {
    let calls = 0;
    const early = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      store: EMPTY,
      prepare: async (t) => (calls++, ready(t.wallet)),
    });
    const starting = await post(early, TERMS);
    expect([starting.status, (await json(starting)).error.code]).toEqual([503, "starting"]);
    expect(calls).toBe(0);
    const slots: (bigint | undefined)[] = [];
    const withSlot = { ...store, current: () => ({ ...SNAP, deploySlot: 4_242n }) };
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      store: withSlot,
      prepare: async (t, o) => (slots.push(o.deploySlot), ready(t.wallet)),
    });
    expect((await post(api, TERMS)).status).toBe(200);
    expect(slots).toEqual([4_242n]);
    const upgraded = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async () => Promise.reject(Object.assign(new Error("upgraded"), { name: "ProgramUpgraded" })),
    });
    expect((await json(await post(upgraded, TERMS))).error.code).toBe("program_upgraded");
  });

  test("a refused preparation spends no quota: the ledger is the last check", async () => {
    const f = fakeLedger({ [KEY("a")]: 100 });
    const api = keyedApi({ ledger: f.ledger, prepare: async (t) => ready(t.wallet) });
    await post(api, { ...TERMS, campaign: `${"1".repeat(31)}Z` }); // 404
    await post(api, { ...TERMS, side: "maybe" }); // 400
    await api("/api/v1/keyed/joins/prepare", { key: KEY("a") }); // 405
    expect(f.state.calls).toBe(0);
    expect((await post(api, TERMS)).status).toBe(200);
    expect(f.state.calls).toBe(1);
  });
});
