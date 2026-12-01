/**
 * Purpose: the idle days again, through `mainLoop` itself (Sprint 54, lane qs, the keeper's day, stage 1; the red team's change 5 and the brief's item
 *          4): the loop's own floor, pace and wait, driven on the harness clock by `walkLoop` (kit/day-loop.ts), cost EXACTLY what `runCycle` walked by
 *          `walk` cost (2,461 calls with the pace on, 6,072 with it off: day-walk.test.ts), every call in lane F, and the day's `r`, measured over the
 *          last 20 cycles the loop told it of, is the floor's rate. Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { contextOf, dayOfCtx, DAY, say, walk, world } from "./kit/day-kit";
import { walkLoop } from "./kit/day-loop";

const D0 = 1_900_000_000n;
const onlyF = (n: number) => ({ F: n, W: 0, N: 0, D: 0, P: 0, Q: 0 });
/** What the day should say its floor is a day, worked out here from what the loop told it: the last 20 cycles' F calls over their seconds (the pace's asked wait, never under the 15 s cycle). */
const floorOf = (told: { f: number; askedMs: number; spanMs: number }[]) => {
  const last = told.slice(-20);
  return Math.round((last.reduce((a, c) => a + c.f, 0) / last.reduce((a, c) => a + Math.max(15_000, Math.min(c.askedMs, c.spanMs)) / 1_000, 0)) * 86_400);
};

describe("an idle day through mainLoop", () => {
  test("pace on, then pace off in the same world as day-walk.test.ts: 2,461 then 6,072 calls, all of lane F, `r` the floor's own", async () => {
    const { w, k } = await world();
    const ctx = contextOf(k);
    const on = await walkLoop(w, k, ctx, D0);
    say("idle, pace on, through mainLoop", on);
    expect([on.total, on.by.getMultipleAccounts, on.sends]).toEqual([2_461, 2_161, 0]);
    expect(on.lanes).toEqual(onlyF(2_461));
    expect(dayOfCtx(ctx).day.status()).toMatchObject({ measured: true, floorPerDay: floorOf(on.told) }); // the last 20 cycles the loop told it of
    expect(on.cycles).toBe(2_160);
    const off = await walkLoop(w, k, ctx, D0 + DAY, { idleMs: 15_000 });
    say("idle, pace off, through mainLoop", off);
    expect([off.total, off.by.getMultipleAccounts]).toEqual([6_072, 5_760]);
    expect(off.lanes).toEqual(onlyF(6_072));
    expect(dayOfCtx(ctx).day.status()).toMatchObject({ measured: true, floorPerDay: floorOf(off.told) });
  }, 600_000);

  test("the loop and `walk` agree to the call: the same day through `runCycle` alone", async () => {
    const [a, b] = [await world(), await world()];
    const viaLoop = await walkLoop(a.w, a.k, contextOf(a.k), D0, { seconds: 6 * 3_600 });
    const viaWalk = await walk(b.w, b.k, contextOf(b.k), D0, { seconds: 6 * 3_600 });
    expect([viaLoop.total, viaLoop.cycles]).toEqual([viaWalk.total, viaWalk.cycles]);
    expect(viaLoop.by).toEqual(viaWalk.by);
    expect(viaLoop.lanes).toEqual(viaWalk.lanes);
  }, 300_000);
});
