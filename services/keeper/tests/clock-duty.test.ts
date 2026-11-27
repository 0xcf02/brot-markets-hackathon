/**
 * Purpose: kind 9's two timing duties and kind 10's epoch as tested requirements (src/clock-duty.ts; QUESTION-FORMATS-
 *          SPEC 1.0.2 section 3.4; FD 2026-11-23, D2), on a simulated cluster (tests/kit/clock-sim.ts) whose pace the
 *          keeper measures 5%, 20% and 25% off either way (0.8× and 1.25×, the fix round's bounds): YES is recorded at a
 *          slot at or past N and before the deadline, a crossing 2 s before it included; NO at the deadline's first
 *          second, before the Clock reaches N; kind 10 inside its epoch. A moment beyond the horizon arms nothing and
 *          reads nothing; one already decided at the planning read lands at once through the duty (so a failed send is
 *          retried in a second, not a cycle); a Clock that does not move backs off to a read a minute, alerts once,
 *          and gives the moment up when its budget is spent. The pace's own rule (slot-pace.ts) too.
 * Version: 0.2.0 (the fix round: 0.8× and 1.25×, the stall back-off and the budget; red team H1, M2, M6)
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind } from "@brot/sdk/read";

import { createClockDuties } from "../src/clock-duty";
import { firstSlotOf, SLOTS_PER_EPOCH } from "../src/clock-rules";
import { clampPace, createPaceCache, paceOf } from "../src/slot-pace";
import { ACTUAL_MS, cluster, deadlineIn, harness, open, S0, slotAt, T0 } from "./kit/clock-sim";

const PACES = [0.8, 0.95, 1.05, 1.25].map((k) => ACTUAL_MS * k);

describe("kind 9's YES duty: a slot at or past N, before the deadline", () => {
  for (const measured of PACES)
    for (const before of [20, 2])
      test(`a crossing ${before} s before the deadline, the pace measured at ${measured} ms`, async () => {
        const { c, duties, landed, reads } = harness(measured);
        const D = deadlineIn(60);
        const N = slotAt(D, -before);
        expect(await duties.plan([open({ target: N, deadlineAt: D })], c.chain(), c.now())).toBe(1);
        await c.runUntil(T0 + 120_000);
        const r = landed()[0]!;
        expect(landed().length).toBe(1);
        expect(r.at.slot >= N && r.at.unixTimestamp <= D).toBe(true);
        expect(Number(r.at.slot - N) * ACTUAL_MS).toBeLessThanOrEqual(1_500);
        expect(reads()).toBeLessThanOrEqual(16);
      });
});

describe("kind 9's NO duty: the deadline's first second, before the Clock reaches N", () => {
  for (const measured of PACES)
    test(`a crossing 20 s after the deadline, the pace measured at ${measured} ms`, async () => {
      const { c, duties, landed } = harness(measured);
      const D = deadlineIn(40);
      const N = slotAt(D, 20);
      expect(await duties.plan([open({ target: N, deadlineAt: D })], c.chain(), c.now())).toBe(1);
      await c.runUntil(T0 + 120_000);
      const r = landed()[0]!;
      expect([r.at.unixTimestamp, r.at.slot < N]).toEqual([D + 1n, true]);
    });
});

describe("kind 10: resolved inside its epoch", () => {
  test("the epoch's first slot within the horizon: resolved there, in E", async () => {
    const { c, duties, landed } = harness(ACTUAL_MS);
    const E = S0 / SLOTS_PER_EPOCH + 1n;
    const toStart = Number(firstSlotOf(E) - S0) * ACTUAL_MS;
    await c.runUntil(T0 + toStart - 120_000);
    const o = open({ kind: ReaderKind.StakeShareAtLeast, epoch: E, deadlineAt: BigInt(T0 / 1_000) + 10n ** 7n });
    expect(await duties.plan([o], c.chain(), c.now())).toBe(1);
    await c.runUntil(T0 + toStart + 60_000);
    expect(landed().map((r) => r.at.epoch)).toEqual([E]);
  });
});

describe("the duties' budget", () => {
  test("a moment beyond the horizon arms nothing and reads no Clock", async () => {
    const { c, duties, reads } = harness(ACTUAL_MS);
    const far = open({ target: S0 + 1_000_000n, deadlineAt: deadlineIn(86_400) });
    expect(await duties.plan([far], c.chain(), c.now())).toBe(0);
    await c.runUntil(T0 + 3_600_000);
    expect([reads(), duties.armed()]).toEqual([0, []]);
  });

  test("a campaign the planning read finds decided lands at once through the duty, in one Clock read", async () => {
    const { c, duties, reads, landed } = harness(ACTUAL_MS);
    const decided = open({ target: S0 - 1n, deadlineAt: deadlineIn(86_400) });
    expect(await duties.plan([decided], c.chain(), c.now())).toBe(1);
    expect(duties.armed()).toEqual([decided.address]);
    await c.runUntil(T0 + 1_000);
    expect([reads(), landed().length, duties.armed()]).toEqual([1, 1, []]);
  });

  test("a Clock that does not move backs off to a read a minute, alerts once, then gives the moment up", async () => {
    const c = cluster();
    const [stamps, alerts] = [[] as number[], [] as string[]];
    const frozen = { slot: S0, epoch: S0 / SLOTS_PER_EPOCH, unixTimestamp: BigInt(T0 / 1_000) };
    const duties = createClockDuties({
      ...{ resolve: async () => ({ attempt: "notYet" as const, campaign: "x" as never, detail: null }) },
      ...{ readClock: async () => (stamps.push(c.now()), frozen), pace: async () => ACTUAL_MS, horizonMs: 300_000 },
      ...{ maxReads: 20, now: c.now, setTimer: c.setTimer, alert: (reason: string) => void alerts.push(reason) },
    });
    const o = open({ target: S0 + 10n, deadlineAt: frozen.unixTimestamp + 3_600n });
    expect(await duties.plan([o], frozen, T0)).toBe(1);
    await c.runUntil(T0 + 3_600_000);
    expect([stamps.length, duties.armed(), alerts]).toEqual([20, [], ["stalled", "budget_spent"]]);
    const gaps = stamps.slice(1).map((at, i) => at - stamps[i]!);
    expect(gaps.slice(-5).every((g) => g === 60_000)).toBe(true);
    // The same moment is never re-armed with a fresh budget, however many cycles plan it again.
    expect(await duties.plan([o], frozen, c.now())).toBe(0);
  });

  test("the pace: total time over total slots, clamped, cached for the age the caller asks", async () => {
    expect(
      paceOf([
        { numSlots: 255n, samplePeriodSecs: 60 },
        { numSlots: 256n, samplePeriodSecs: 60 },
      ]),
    ).toBeCloseTo(234.83, 1);
    expect([paceOf([]), clampPace(50), clampPace(5_000), clampPace(400)]).toEqual([null, 200, 1_000, 400]);
    let t = 0;
    let calls = 0;
    const cache = createPaceCache(
      async () => (calls++, 235),
      () => t,
    );
    await cache.get(600_000);
    t = 599_999;
    await cache.get(600_000);
    t = 600_000;
    await cache.get(600_000);
    expect([calls, cache.reads()]).toEqual([2, 2]);
  });
});
