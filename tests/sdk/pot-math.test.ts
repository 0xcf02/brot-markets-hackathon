/**
 * Purpose: the SDK's pot of N answers (packages/sdk/src/read/math/pot-curve.ts, pot-snapshot.ts, pot-settle.ts) against
 *          QUESTION-FORMATS-SPEC 1.0.4 sections 6.7, 7.2 to 7.5 and 15, ahead of lane qp's Rust and vectors: the
 *          plateau curve at every second of the 168-hour question's entry period against an independent computation and
 *          within 1 bp of the float curve, with section 7.2's named weights; the weighted floors and the u128 products
 *          near `u64::MAX`; the sections' worked examples to the unit (63's pot, the late bot on round 3's and round 5's
 *          pots, 86's tie, 71's NobodyRight, F-07's step, the guess's 10%); the Turbo of NobodyRight back at 80%. The
 *          differential test against today's two-sided vectors is ./pot-differential.test.ts. Needs no binary. Filter:
 *          `bun test tests/ -t "the pot's math in the SDK"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

const U = 1_000_000n; // one US$ in the examples' units
const HOUR = 3_600n;
/** Question 63's 168-hour pot: opens at 0, entries close at hour 144. */
const CLOSE = 144n * HOUR;
const w = (t: bigint) => R.potWeightBps(t, 0n, CLOSE);

/** A pot's books from per-answer early amounts and weighted amounts (no late, no Turbo unless given). */
function books(pool: bigint[], weighted: bigint[] = pool, turbo: bigint[] = pool.map(() => 0n)): R.PotBooksInput {
  const zero = pool.map(() => 0n);
  return { pool, late: zero, turbo, lateTurbo: zero, weighted, weightedTurbo: turbo };
}
/** A Loaf pot: fee 10%, cap 5%, one-sided 1%, share 1%, Turbo fee 20%, a prize of US$425. */
const loaf = (b: R.PotBooksInput, winners: number, over: Partial<R.PotSnapshotInput> = {}): R.PotSnapshotInput => ({
  verdict: { kind: "Answers", winners },
  answers: b.pool.length,
  books: b,
  prize: 425n * U,
  openingFee: 75n * U,
  sponsorPrize: 0n,
  feeBps: 1_000,
  feeCapBps: 500,
  oneSidedFeeBps: 100,
  creatorShareBps: 100,
  turboFeeBps: 2_000,
  creatorIsTeam: false,
  ...over,
});

describe("the pot's math in the SDK", () => {
  test("the plateau curve: section 7.2's weights, every second against an independent computation", () => {
    expect([0n, 72n * HOUR, 72n * HOUR + 1n, 84n * HOUR, 105n * HOUR, 120n * HOUR, 125n * HOUR].map(w)).toEqual([
      10_000, 10_000, 9_999, 8_416, 5_645, 3_666, 3_006,
    ]);
    expect([w(143n * HOUR), w(CLOSE - 1n), w(CLOSE)]).toEqual([631, 500, 500]);
    const [e, h] = [Number(CLOSE), Number(CLOSE) / 2];
    for (let t = 0; t <= e; t++) {
      const independent = t <= h ? 10_000 : 500 + Math.floor((9_500 * (e - t)) / (e - h));
      const got = w(BigInt(t));
      if (got !== independent) throw new Error(`second ${t}: ${got} against ${independent}`);
      const float = t <= h ? 1 : 0.05 + (0.95 * (e - t)) / (e - h);
      if (Math.abs(got - float * 10_000) >= 1) throw new Error(`second ${t}: ${got} is 1 bp or more off ${float}`);
    }
    for (const bad of [-1n, CLOSE + 1n]) expect(() => w(bad)).toThrow(R.BrotRefusal);
  });

  test("the weighted floors, and the u128 products near u64::MAX", () => {
    // The weighted floor binds only under 10,000 base units at 500 bps (round 5, F-7).
    const atEnd = [0n, 1n, 19n, 19_999n, 20_000n].map((x) => R.weightedAmount(x, 500));
    expect(atEnd).toEqual([0n, 1n, 1n, 999n, 1_000n]);
    expect(R.weightedAmount(R.U64_MAX, 10_000)).toBe(R.U64_MAX);
    expect(R.weightedAmount(R.U64_MAX, 631)).toBe((R.U64_MAX * 631n) / 10_000n);
    expect(R.potSplitPayout(R.U64_MAX, R.U64_MAX, R.U64_MAX)).toBe(R.U64_MAX);
    expect(() => R.potSplitPayout(2n, 10n, 1n)).toThrow(R.BrotRefusal);
    expect(() => R.weightedAmount(1n, 10_001)).toThrow(R.BrotRefusal);
  });

  test("63's pot, every join at the opening: ETH wins, fee min(70, 50) = 50, share 10", () => {
    const s = R.potSnapshot(loaf(books([400n * U, 300n * U, 200n * U, 100n * U]), 0b0010));
    expect([s.mode, s.earlyRight, s.earlyWrong, s.fee, s.share]).toEqual([
      R.PotSettleMode.Split,
      300n * U,
      700n * U,
      50n * U,
      10n * U,
    ]);
    expect(s.distributable).toBe(1_365n * U); // 1,000 − 60 + the prize's 425
    expect(s.brotKeeps).toBe(125n * U); // the fee and the opening fee
  });

  test("the late bot at hour 143 (w 631) on round 3's and round 5's pots: US$319 and US$895 if right", () => {
    for (const [day0, paid, dist] of [
      [[400n, 300n, 200n, 100n], 319n, 2_345n],
      [[100n, 400n, 300n, 200n], 895n, 2_315n],
    ] as const) {
      const bot = 1_000n * U;
      const botWeighted = R.weightedAmount(bot, w(143n * HOUR));
      const pool = day0.map((x, i) => x * U + (i === 0 ? bot : 0n));
      const weighted = day0.map((x, i) => x * U + (i === 0 ? botWeighted : 0n));
      const s = R.potSnapshot(loaf(books(pool, weighted), 0b0001));
      expect(s.distributable).toBe(dist * U);
      expect(R.potSplitPayout(botWeighted, s.distributable, s.weightedRight) / U).toBe(paid);
    }
  });

  test("86's tie: BONK and WIF win together, US$13.71 for US$10 and US$137.14 for US$100", () => {
    const s = R.potSnapshot(loaf(books([400n * U, 300n * U, 200n * U, 100n * U]), 0b0011, { prize: 0n }));
    expect([s.earlyRight, s.earlyWrong, s.fee, s.share, s.distributable]).toEqual([
      700n * U,
      300n * U,
      30n * U,
      10n * U,
      960n * U,
    ]);
    expect(R.potSplitPayout(10n * U, s.distributable, s.weightedRight)).toBe(13_714_285n);
    expect(R.potSplitPayout(100n * U, s.distributable, s.weightedRight)).toBe(137_142_857n);
  });

  test("71's NobodyRight: Brot US$100, the creator US$10, US$890 back; the prize to its payer; Turbo back at 80%", () => {
    const b = books([500n * U, 300n * U, 200n * U, 0n, 0n], undefined, [50n * U, 0n, 0n, 0n, 0n]);
    const s = R.potSnapshot(loaf(b, 0b10000));
    expect([s.mode, s.fee, s.share, s.distributable, s.toOpener]).toEqual([
      R.PotSettleMode.NobodyRight,
      100n * U,
      10n * U,
      890n * U,
      425n * U,
    ]);
    expect(R.potNobodyRightRefund(500n * U, s.distributable, s.earlyWrong)).toBe(445n * U);
    const back = R.potEntryTurbo(s.mode, s.turbo, 0n, { onRight: 0n, weightedOnRight: 0n, onWrong: 50n * U, late: 0n });
    expect(back).toBe(40n * U);
  });

  test("F-07's step: US$10,000 alone on A is OneSided; US$1 on B makes it NobodyRight", () => {
    const alone = R.potSnapshot(loaf(books([10_000n * U, 0n, 0n]), 0b100));
    expect(alone.mode).toBe(R.PotSettleMode.OneSided);
    const step = R.potSnapshot(loaf(books([10_000n * U, 1n * U, 0n]), 0b100));
    expect([step.mode, step.fee, step.share]).toEqual([R.PotSettleMode.NobodyRight, 1_000_100_000n, 100_010_000n]);
    // Everyone right, and a losing side too small for the fees, are OneSided; no entry at all is a Refund.
    expect(R.potSnapshot(loaf(books([5n * U, 5n * U]), 0b11)).mode).toBe(R.PotSettleMode.OneSided);
    expect(R.potSnapshot(loaf(books([100n * U, 1n]), 0b01)).mode).toBe(R.PotSettleMode.OneSided);
    expect(R.potSnapshot(loaf(books([0n, 0n]), 0b01)).mode).toBe(R.PotSettleMode.Refund);
  });

  test("the guess: the nearest US$210 of US$2,100 win, each winning dollar about US$9.40", () => {
    const entries: R.GuessEntry[] = [
      ...Array.from({ length: 200 }, (_, i) => ({ guess: BigInt(i), early: 10n * U })),
      ...Array.from({ length: 100 }, (_, i) => ({ guess: BigInt(1_000 + i), early: 1n * U })),
    ].map((e) => ({ ...e, turbo: 0n, weighted: e.early, weightedTurbo: 0n }));
    const sums = R.guessSums(entries, 0n, 20n);
    expect([sums.stakeWithin, sums.stakeInside]).toEqual([210n * U, 200n * U]);
    expect(R.guessRadiusConfirmed(sums.stakeWithin, sums.stakeInside, 2_100n * U)).toBe(true);
    expect(R.guessRadiusConfirmed(sums.stakeWithin, sums.stakeWithin, 2_100n * U)).toBe(false);
    const b = books([2_100n * U]);
    const s = R.potSnapshot({ ...loaf(b, 0b1, { prize: 0n }), guess: { ...sums } });
    expect([s.mode, s.fee, s.share, s.distributable]).toEqual([R.PotSettleMode.Split, 105n * U, 21n * U, 1_974n * U]);
    expect(R.potSplitPayout(1n * U, s.distributable, s.weightedRight)).toBe(9_400_000n);
  });
});
