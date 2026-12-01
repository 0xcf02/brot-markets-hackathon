/**
 * Purpose: the keeper's day count, pure (Sprint 54, lane qs, the day's stage 1; design v2 R1, R2, R7): every call in exactly one lane and `used` their
 *          sum (weights included); the floor's rate `r` by min(asked, spanned) over the last 20 finished cycles, so a send that stretches the cycles
 *          cannot lower it (the red team's S1: v1 read 1/65 where the floor is 1/15) and a poke that shortens one cannot raise it; `R_BOOT`, said not
 *          measured, until 20 cycles (or a stored `r` under 15 minutes old); `resF` at the first second and the last millisecond; the roll zeroing the
 *          lanes; a file of an earlier day waiting for its witness. Every constant is read from `DAY_PROPS`.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { createCallDay, LANES, type DaySnapshot, emptyLanes } from "../src/call-day";
import { DAY_MS, DAY_PROPS as P } from "../src/day-props";

const D = 20_000;
const CYCLE = 15_000;
function make(o: { allowance?: number | null; now?: number; weights?: Record<string, number> } = {}) {
  const clock = { ms: o.now ?? D * DAY_MS + 12 * 3_600_000 };
  const day = createCallDay({ allowance: o.allowance === undefined ? 13_600 : o.allowance, nowMs: () => clock.ms, cycleMs: CYCLE, batchMax: 10, weights: o.weights });
  return { day, clock };
}
const cycles = (day: ReturnType<typeof make>["day"], n: number, c: { f: number; askedMs: number; spanMs: number }) => {
  for (let i = 0; i < n; i++) day.cycleDone(c);
};

describe("the count: every call in exactly one lane", () => {
  test("a call adds its weight to its lane and to `used`; `used` is always the lanes' sum", () => {
    const { day } = make({ weights: { getProgramAccounts: 10 } });
    for (const [i, lane] of LANES.entries()) for (let k = 0; k <= i; k++) day.count(lane, "getMultipleAccounts");
    day.count("D", "getProgramAccounts");
    expect(day.lanes()).toEqual({ F: 1, W: 2, N: 3, D: 14, P: 5, Q: 6 });
    expect(day.used()).toBe(Object.values(day.lanes()).reduce((a, b) => a + b, 0));
    expect(day.used()).toBe(31);
  });
  test("weights are 1 by default for every method", () => {
    const { day } = make();
    for (const m of ["getMultipleAccounts", "getProgramAccounts", "sendTransaction", "unknown"]) day.count("F", m);
    expect(day.used()).toBe(4);
  });
  test("onCount hears each call with the lane and the new total", () => {
    const heard: [string, number][] = [];
    const day = createCallDay({ allowance: 1, nowMs: () => 0, cycleMs: CYCLE, batchMax: 10, onCount: (l, u) => heard.push([l, u]) });
    day.count("W", "a");
    day.count("Q", "b");
    expect(heard).toEqual([["W", 1], ["Q", 2]]);
  });
});

describe("`r` by min(asked, spanned), over the last 20 finished cycles (R2)", () => {
  test("before 20 cycles `r` is R_BOOT and NOT measured; at 20 it is measured", () => {
    const { day } = make();
    cycles(day, 19, { f: 1, askedMs: 40_000, spanMs: 40_000 });
    expect(day.rate()).toEqual({ r: P.R_BOOT, measured: false });
    cycles(day, 1, { f: 1, askedMs: 40_000, spanMs: 40_000 });
    expect(day.rate()).toEqual({ r: 1 / 40, measured: true });
  });
  test("S1: a floor of 2 calls per 15 s while sends stretch each cycle to 65 s: r is 2/15, not 2/65", () => {
    const { day } = make();
    cycles(day, P.RATE_CYCLES, { f: 2, askedMs: 15_000, spanMs: 65_000 }); // the pace asked 15 s; the send took 50 s more
    expect(day.rate().r).toBeCloseTo(2 / 15, 12);
    expect(2 / 65).toBeLessThan(day.rate().r); // v1's reading, the lower one
  });
  test("a poke that shortens a cycle cannot raise `r`: the seconds never fall under the cycle's length", () => {
    const { day } = make();
    cycles(day, P.RATE_CYCLES, { f: 1, askedMs: 40_000, spanMs: 5_000 }); // woken after 5 s
    expect(day.rate().r).toBeCloseTo(1 / 15, 12);
  });
  test("only the last 20 cycles count", () => {
    const { day } = make();
    cycles(day, 30, { f: 10, askedMs: 20_000, spanMs: 20_000 });
    cycles(day, 20, { f: 1, askedMs: 20_000, spanMs: 20_000 });
    expect(day.rate().r).toBeCloseTo(1 / 20, 12);
  });
  test("a stored `r` under 900 s old is trusted at boot (measured); an older one is R_BOOT, not measured", () => {
    const snap = (rAtMs: number): DaySnapshot => ({ day: D, used: 100, lanes: { ...emptyLanes(), F: 100 }, r: 0.01, rAtMs, skewAtRollMs: 0 });
    const { day, clock } = make();
    day.restore(snap(clock.ms - 899_000), 25);
    expect(day.rate()).toEqual({ r: 0.01, measured: true });
    const old = make();
    old.day.restore(snap(old.clock.ms - 901_000), 25);
    expect(old.day.rate()).toEqual({ r: P.R_BOOT, measured: false });
  });
});

describe("`resF`: the floor still to be paid before the next UTC midnight", () => {
  test("ceil(r x the seconds left): at the first second, at noon and at the last millisecond", () => {
    const { day, clock } = make({ now: D * DAY_MS });
    cycles(day, P.RATE_CYCLES, { f: 2, askedMs: 15_000, spanMs: 15_000 });
    expect(day.resF()).toBe(Math.ceil((2 / 15) * 86_400));
    clock.ms = D * DAY_MS + 12 * 3_600_000;
    expect(day.resF()).toBe(Math.ceil((2 / 15) * 43_200));
    clock.ms = (D + 1) * DAY_MS - 1;
    expect(day.resF()).toBe(1);
  });
  test("with `r` not measured it is R_BOOT's, said so in the status", () => {
    const { day } = make({ now: D * DAY_MS });
    expect(day.resF()).toBe(Math.ceil(P.R_BOOT * 86_400));
    expect(day.status().measured).toBe(false);
  });
});

describe("the day's words, the roll, a file of an earlier day (R7, R11)", () => {
  test("no allowance is a word, never a stop; `t` is the allowance less GUARD", () => {
    expect(make({ allowance: null }).day.status()).toMatchObject({ allowance: null, t: null, words: ["no_allowance"] });
    expect(make().day.status()).toMatchObject({ allowance: 13_600, t: 13_600 - P.GUARD, words: [] });
  });
  test("a head batch inside the next day, chain and machine agreeing, rolls: the lanes are zeroed and the stale words go with them", () => {
    const { day, clock } = make({ now: D * DAY_MS + 100 });
    day.observeHead((D * DAY_MS + 100) / 1_000); // the first sane skew: the anchor
    day.count("Q", "x");
    day.word("state_stale");
    clock.ms = (D + 1) * DAY_MS + 3_000;
    expect(day.observeHead(clock.ms / 1_000)).toBe(true);
    expect([day.used(), day.lanes().Q, day.day(), day.status().words]).toEqual([0, 0, D + 1, []]);
  });
  test("a machine at the next day with no witness keeps counting in the old day and says no_roll", () => {
    const { day, clock } = make({ now: D * DAY_MS + 100 });
    day.observeHead((D * DAY_MS + 100) / 1_000);
    day.count("F", "x");
    clock.ms = (D + 1) * DAY_MS + 3_000;
    expect(day.observeHead((clock.ms - 5_000_000) / 1_000)).toBe(false); // the chain is 5,000 s behind
    day.count("F", "x");
    expect([day.used(), day.day(), day.status().words]).toEqual([2, D, ["no_roll"]]);
  });
  test("a file of an earlier day restored at boot is no witness: the stored day stays, no_roll, until a head batch gives one", () => {
    const { day, clock } = make({ now: (D + 1) * DAY_MS + 5_000 });
    day.restore({ day: D, used: 500, lanes: { ...emptyLanes(), F: 500 }, r: null, rAtMs: null, skewAtRollMs: 0 }, 25);
    expect([day.used(), day.day(), day.status().words, day.lanes().F]).toEqual([525, D, ["no_roll"], 525]);
    expect(day.observeHead(clock.ms / 1_000)).toBe(true);
    expect([day.used(), day.day(), day.status().words]).toEqual([0, D + 1, []]);
  });
  test("the reserves of a view are in the status: resD with its `seen`, resP", () => {
    const { day } = make({ now: D * DAY_MS });
    day.setView({ openDueToday: 1, poolTracksLeft: 0, clockArmed: 0, crossingsArmed: 0, recordSteps: 0, untallied: [], potsFinalizable: 0, potsLastCount: 0, grant: { used: 0, txLeft: 0 }, paying: [{ entriesOpen: 6 }] });
    expect(day.status()).toMatchObject({ seenD: P.CALLS_OPEN_DUE, resD: P.CALLS_OPEN_DUE + P.DUTY_CALLS });
    expect(day.status().resP).toBe(2 * P.PAY_ROUNDS + P.EST_TX);
  });
});
