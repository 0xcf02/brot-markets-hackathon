/**
 * Purpose: the keeper's main loop with an injected clock, wait and stop, and what it tells the day (Sprint 54, lane qs, the keeper's day, stage 1; the
 *          red team's change 5: `mainLoop` waited on real timers, read `Date.now` and never returned, so a walked day could not drive it). This is a
 *          PRODUCTION change with its own test: the defaults are what the keeper ran (real timers, `Date.now`, never stop: the second test runs the loop
 *          with none injected), and the injected ones let a day be walked on a harness clock. Through the real loop: `cycleDone` hears each finished
 *          cycle's F calls, the wait the pace ASKED for and the span, so a cycle stretched by a send (65 s where the pace asked 15) leaves `r` at the
 *          floor's rate, not a fifth of it (the red team's S1, through `mainLoop`); `/healthz` serves the day's status and the minute line carries it.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import type { KeeperConfig } from "../src/config";
import type { CycleContext } from "../src/cycle";
import { startHealth, type KeeperState } from "../src/health";
import { mainLoop } from "../src/main-loop";
import { createPokeWait } from "../src/pace";
import { minuteLine, startDay } from "../src/day-wire";
import { keeperContext, keeperWorld } from "./kit/settle-world";

const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const real = console.log;
  console.log = () => {};
  try {
    return await run();
  } finally {
    console.log = real;
  }
};
const config = (cycleMs: number) => ({ cycleMs, pace: null, dryRun: false, solFloorLamports: 0n }) as unknown as KeeperConfig;
const fresh = (): KeeperState => ({ cluster: "local", startedAt: "t0", cycles: 0, last: null, lastError: null });

async function rig(nowMs: () => number) {
  const kw = await keeperWorld();
  const wired = startDay({ config: { allowance: 13_600, statePath: null, warnings: [] }, transport: kw.chain.transport as never, cluster: "local", cycleMs: 15_000, batchMax: 10, nowMs });
  const base = keeperContext(kw);
  const ctx: CycleContext = { ...base, landing: { ...base.landing, rpc: wired.rpc, lanes: wired.lanes }, day: wired };
  return { kw, wired, ctx };
}

describe("the loop on an injected clock, wait and stop", () => {
  test("it runs until `stop` says so, waits what it asks, and tells the day each finished cycle (S1: a stretched cycle leaves `r` at the floor's rate)", async () => {
    let ms = 1_000_000_000;
    const { wired, ctx } = await rig(() => ms);
    const [waits, perCycle] = [[] as [number, number][], [] as number[]];
    let before = 0;
    const state = fresh();
    await quiet(() =>
      mainLoop({
        ...{ config: config(15_000), state, cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true, day: wired },
        now: () => ms,
        wait: async (floor, target) => {
          waits.push([floor, target]);
          perCycle.push(wired.day.lanes().F - before);
          before = wired.day.lanes().F;
          ms += target + 50_000; // a send stretched the cycle to 65 s where the pace asked for 15
        },
        stop: () => waits.length >= 25,
      }),
    );
    expect([state.cycles, waits.length]).toEqual([25, 25]);
    expect(waits.every(([floor, target]) => floor === 15_000 && target === 15_000)).toBe(true); // the loop's own floor and target, untouched
    const { r, measured } = wired.day.rate();
    expect(measured).toBe(true);
    const last20 = perCycle.slice(-20).reduce((a, b) => a + b, 0);
    expect(r).toBeCloseTo(last20 / (20 * 15), 12); // F calls over the ASKED 15 s each, not the 65 s spanned
    expect(r).toBeGreaterThan(last20 / (20 * 65));
  });

  test("with NOTHING injected it is the loop it always was: real timers, `Date.now`, and it ends only when `stop` is given", async () => {
    const { wired, ctx } = await rig(Date.now);
    const heard: { askedMs: number; spanMs: number }[] = [];
    const spy = { day: wired.day, cycleDone: (c: { f: number; askedMs: number; spanMs: number }) => (heard.push(c), wired.cycleDone(c)) };
    const state = fresh();
    const t0 = performance.now();
    await quiet(() =>
      mainLoop({ ...{ config: config(25), state, cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true, day: spy }, stop: () => state.cycles >= 3 }),
    );
    expect(state.cycles).toBe(3);
    expect(performance.now() - t0).toBeGreaterThan(40); // three real waits of about 25 ms each
    expect(heard.length).toBe(3);
    expect(heard.every((c) => c.askedMs === 25 && c.spanMs >= 15)).toBe(true); // `Date.now`'s span, the wait the config asked
  });

  test("a loop given no day runs as before (the day is optional)", async () => {
    let ms = 0;
    const { ctx } = await rig(() => ms);
    const state = fresh();
    await quiet(() =>
      mainLoop({
        ...{ config: config(1_000), state, cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true },
        now: () => ms,
        wait: async (_f, target) => void (ms += target),
        stop: () => state.cycles >= 2,
      }),
    );
    expect(state.cycles).toBe(2);
  });
});

describe("/healthz and the minute line say what the day sees", () => {
  test("GET /healthz carries `day`: used, the allowance, `T`, the six lanes, the floor, the reserves and the words", async () => {
    const { wired, ctx } = await rig(() => 1_000_000_000);
    await quiet(() => mainLoop({ ...{ config: config(1), state: fresh(), cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true }, stop: (() => { let n = 0; return () => n++ >= 2; })() }));
    const state = fresh();
    const server = startHealth("127.0.0.1", 0, () => ({ ...state, day: wired.day.status() }));
    try {
      const body = (await (await fetch(`http://127.0.0.1:${server.port}/healthz`)).json()) as { day: ReturnType<typeof wired.day.status> };
      expect(body.day).toMatchObject({ allowance: 13_600, t: 13_300, words: ["no_state"], measured: false });
      expect(Object.keys(body.day.lanes)).toEqual(["F", "W", "N", "D", "P", "Q"]);
      expect(Object.values(body.day.lanes).reduce((a, b) => a + b, 0)).toBe(body.day.used);
      expect(body.day.used).toBeGreaterThan(0);
      expect(body.day).toHaveProperty("resD");
      expect(body.day).toHaveProperty("resP");
    } finally {
      void server.stop(true);
    }
  });

  test("the `rpc-minute` line: the counts by method and Sprint 53's `day` as before; the day's status when there is one, RPC B's apart", async () => {
    const { wired } = await rig(() => 1_000_000_000);
    expect(minuteLine({ counts: { a: 1 }, countsB: null, used: 7, day: null })).toEqual({ counts: { a: 1 }, day: 7 });
    expect(minuteLine({ counts: null, countsB: { b: 2 }, used: 7, day: null })).toEqual({ counts: {}, day: 7, rpcB: { b: 2 } });
    const line = minuteLine({ counts: { a: 1 }, countsB: null, used: 7, day: wired });
    expect(line).toMatchObject({ counts: { a: 1 }, day: 7, dayStatus: { allowance: 13_600, used: 0 } });
  });
});
