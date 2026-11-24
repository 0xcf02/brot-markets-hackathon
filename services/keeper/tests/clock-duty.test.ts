/**
 * Purpose: kind 9's two timing duties and kind 10's epoch as tested requirements (src/clock-duty.ts; QUESTION-FORMATS-
 *          SPEC 1.0.2 section 3.4; FD 2026-11-23, D2), on a simulated cluster: its slots advance at their own pace while
 *          the keeper only knows the pace it measured (5% off either way), a timer fires on a virtual clock, and the
 *          resolve is recorded at the Clock it would read. YES is resolved at the first slot at or past N and before the
 *          deadline, within a second of the crossing; NO at the deadline's first second, before the Clock
 *          reaches N; kind 10 inside its epoch. A moment beyond the next cycle arms nothing and reads nothing; a duty's
 *          reads are bounded. The pace's own rule (pace.ts) too.
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind, type Campaign, type ChainTime } from "@brot/sdk/read";

import type { OpenCampaign } from "../src/campaigns";
import { createClockDuties } from "../src/clock-duty";
import { CLOCK_SYSVAR, decidable, firstSlotOf, SLOTS_PER_EPOCH } from "../src/clock-rules";
import { createPaceCache, paceOf } from "../src/pace";

const S0 = 524_000_000n;
const T0 = 1_800_000_000_000; // ms
const ACTUAL_MS = 235;

/** A cluster whose slot advances every `ACTUAL_MS` from `S0` at `T0`, its Clock in whole seconds. */
function cluster() {
  let t = T0;
  const timers: { at: number; run: () => void }[] = [];
  const chainAt = (ms: number): ChainTime => {
    const slot = S0 + BigInt(Math.floor((ms - T0) / ACTUAL_MS));
    return { slot, epoch: slot / SLOTS_PER_EPOCH, unixTimestamp: BigInt(Math.floor(ms / 1_000)) };
  };
  return {
    now: () => t,
    chain: () => chainAt(t),
    setTimer: (run: () => void, ms: number) => timers.push({ at: t + ms, run }),
    /** Runs every timer due until `until`, in order, the virtual clock at each one's time. */
    async runUntil(until: number) {
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > until) break;
        timers.shift();
        t = next.at;
        next.run();
        await new Promise((done) => setTimeout(done, 0));
        await new Promise((done) => setTimeout(done, 0));
      }
      t = Math.max(t, until);
    },
  };
}

const open = (over: Partial<Campaign>): OpenCampaign =>
  ({
    address: "Camp1111111111111111111111111111111111111111",
    campaign: { kind: ReaderKind.ClockAtLeast, metricAccount: CLOCK_SYSVAR, epoch: 0n, ...over },
  }) as unknown as OpenCampaign;

/** The duties over the simulated cluster, the keeper measuring `measuredMs` a slot; every resolve's Clock recorded. */
function harness(measuredMs: number) {
  const c = cluster();
  const resolved: ChainTime[] = [];
  let clockReads = 0;
  const duties = createClockDuties({
    resolve: async (o) => {
      resolved.push(c.chain());
      const attempt = decidable(o.campaign, c.chain()) ? "resolved" : "notYet";
      return { attempt, campaign: o.address as never, detail: null };
    },
    readClock: async () => (clockReads++, c.chain()),
    pace: async () => measuredMs,
    horizonMs: 65_000,
    now: c.now,
    setTimer: c.setTimer,
  });
  return { c, duties, resolved, reads: () => clockReads };
}

/** The slot crossed `secs` after the deadline (negative: before it), at the cluster's own pace. */
const slotAt = (deadline: bigint, secs: number) =>
  S0 + BigInt(Math.floor((Number(deadline) * 1_000 + secs * 1_000 - T0) / ACTUAL_MS));

describe("kind 9's YES duty: the first slot at or past N, before the deadline", () => {
  for (const measured of [ACTUAL_MS * 0.95, ACTUAL_MS * 1.05])
    test(`a crossing 20 s before the deadline, the pace measured at ${measured} ms`, async () => {
      const { c, duties, resolved, reads } = harness(measured);
      const D = BigInt(T0 / 1_000) + 60n;
      const N = slotAt(D, -20);
      const o = open({ target: N, deadlineAt: D });
      expect(await duties.plan([o], c.chain(), c.now())).toBe(1);
      await c.runUntil(T0 + 120_000);
      expect(resolved.length).toBe(1);
      const [r] = resolved as [ChainTime];
      expect(r.slot >= N && r.unixTimestamp <= D).toBe(true);
      // Read within a second of the crossing, in a handful of Clock reads.
      expect(Number(r.slot - N) * ACTUAL_MS).toBeLessThanOrEqual(1_000);
      expect(reads()).toBeLessThanOrEqual(8);
    });
});

describe("kind 9's NO duty: the deadline's first second, before the Clock reaches N", () => {
  test("a crossing 20 s after the deadline is read before it, at the deadline's first second", async () => {
    const { c, duties, resolved } = harness(ACTUAL_MS);
    const D = BigInt(T0 / 1_000) + 40n;
    const N = slotAt(D, 20);
    expect(await duties.plan([open({ target: N, deadlineAt: D })], c.chain(), c.now())).toBe(1);
    await c.runUntil(T0 + 120_000);
    const [r] = resolved as [ChainTime];
    expect([r.unixTimestamp, r.slot < N]).toEqual([D + 1n, true]);
  });
});

describe("kind 10: resolved inside its epoch", () => {
  test("the epoch's first slot within the next cycle: resolved there, in E", async () => {
    const { c, duties, resolved } = harness(ACTUAL_MS);
    const E = S0 / SLOTS_PER_EPOCH + 1n;
    const toStart = Number(firstSlotOf(E) - S0) * ACTUAL_MS;
    await c.runUntil(T0 + toStart - 30_000);
    const o = open({ kind: ReaderKind.StakeShareAtLeast, epoch: E, deadlineAt: BigInt(T0 / 1_000) + 10n ** 7n });
    expect(await duties.plan([o], c.chain(), c.now())).toBe(1);
    await c.runUntil(T0 + toStart + 60_000);
    expect(resolved.map((r) => r.epoch)).toEqual([E]);
  });
});

describe("the duties' budget", () => {
  test("a moment beyond the next cycle arms nothing and reads no Clock; a decided campaign is the cycle's", async () => {
    const { c, duties, reads } = harness(ACTUAL_MS);
    const far = open({ target: S0 + 1_000_000n, deadlineAt: BigInt(T0 / 1_000) + 86_400n });
    const decided = open({ target: S0 - 1n, deadlineAt: BigInt(T0 / 1_000) + 86_400n });
    expect(await duties.plan([far, decided], c.chain(), c.now())).toBe(0);
    await c.runUntil(T0 + 3_600_000);
    expect([reads(), duties.armed()]).toEqual([0, []]);
  });

  test("a duty whose target the Clock never reaches gives up after its reads, never polling every slot", async () => {
    const c = cluster();
    let reads = 0;
    const frozen = { slot: S0, epoch: S0 / SLOTS_PER_EPOCH, unixTimestamp: BigInt(T0 / 1_000) };
    const duties = createClockDuties({
      ...{ resolve: async () => ({ attempt: "notYet" as const, campaign: "x" as never, detail: null }) },
      ...{ readClock: async () => (reads++, frozen), pace: async () => ACTUAL_MS, horizonMs: 65_000, maxReads: 20 },
      ...{ now: c.now, setTimer: c.setTimer },
    });
    expect(await duties.plan([open({ target: S0 + 10n, deadlineAt: frozen.unixTimestamp + 3_600n })], frozen, T0)).toBe(
      1,
    );
    await c.runUntil(T0 + 3_600_000);
    expect([reads, duties.armed()]).toEqual([20, []]);
  });

  test("the pace: total time over total slots, cached for the age the caller asks", async () => {
    expect(
      paceOf([
        { numSlots: 255n, samplePeriodSecs: 60 },
        { numSlots: 256n, samplePeriodSecs: 60 },
      ]),
    ).toBeCloseTo(234.83, 1);
    expect(paceOf([])).toBeNull();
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
