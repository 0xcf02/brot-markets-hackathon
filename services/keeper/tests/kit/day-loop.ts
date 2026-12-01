/**
 * Purpose: `walkLoop`, the day walks' second driver (Sprint 54, lane qs, the keeper's day, stage 1; the red team's change 5): the same span as `walk`,
 *          but through `mainLoop` itself (main-loop.ts) on the harness clock: its floor, its pace, its poke wait and its `cycleDone` that tells the day
 *          each finished cycle, with the loop's wait, clock and stop injected (the defaults are what the keeper runs). The loop's wait settles the
 *          Cake runner, moves the machine and chain clocks by what the loop asked and the loop ends at `seconds`. The loop's own log lines are muted.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { expect, setSystemTime } from "bun:test";

import { setTime } from "../../../../tests/brot/setup";
import type { KeeperConfig } from "../../src/config";
import type { CycleContext } from "../../src/cycle";
import type { KeeperState } from "../../src/health";
import { mainLoop } from "../../src/main-loop";
import { createPokeWait } from "../../src/pace";
import { dayOfCtx, methods, minus, sum, talliedBy, type Any, type K, type Walk } from "./day-kit";

/**
 * The same span through `mainLoop` itself on the harness clock (the keeper's own loop: its floor, its pace, its poke wait and its `cycleDone`), the
 * wait being the harness's: it settles the Cake runner, moves the machine and chain clocks by what the loop asked, and ends the loop at `seconds`.
 */
/** What the loop told the day at each finished cycle: its F calls, the wait the pace asked for, the span (ms). */
export type Told = { f: number; askedMs: number; spanMs: number };

export async function walkLoop(w: Any, k: K, ctx: CycleContext, from: bigint, o: { seconds?: number; idleMs?: number; cycleMs?: number } = {}): Promise<Walk & { told: Told[] }> {
  const before = k.chain.calls.length;
  const lanesBefore = talliedBy(ctx);
  let ms = Number(from) * 1_000;
  const end = ms + (o.seconds ?? 86_400) * 1_000;
  const clocks = () => (setSystemTime(new Date(ms)), setTime(w.client, BigInt(Math.floor(ms / 1_000))));
  const state: KeeperState = { cluster: "devnet", startedAt: "", cycles: 0, last: null, lastError: null };
  const config = { cycleMs: o.cycleMs ?? 15_000, pace: { idleMs: o.idleMs ?? 40_000 }, dryRun: false, solFloorLamports: 0n } as unknown as KeeperConfig;
  clocks();
  const told: Told[] = [];
  const day = { day: dayOfCtx(ctx).day, cycleDone: (c: Told) => (told.push(c), dayOfCtx(ctx).cycleDone(c)) };
  const [realLog, quiet] = [console.log, () => {}];
  console.log = quiet;
  try {
    await mainLoop({
      ...{ config, state, cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true, day },
      now: () => ms,
      wait: async (_floor, target) => (await ctx.cake?.idle(), (ms += target), clocks()),
      stop: () => ms >= end,
    });
  } finally {
    console.log = realLog;
  }
  setSystemTime();
  const by = methods(k.chain.calls.slice(before));
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  const lanes = minus(talliedBy(ctx), lanesBefore);
  expect(sum(lanes)).toBe(total);
  return { cycles: state.cycles, hot: 0, why: {}, by, total, sends: by.sendTransaction ?? 0, lanes, told };
}

