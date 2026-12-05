/**
 * Purpose: the SDK's pot of N answers (packages/sdk/src/read/math/pot-weight.ts, pot-fee.ts, pot-sums.ts,
 *          pot-snapshot.ts, pot-payout.ts, pot-guess.ts) against QUESTION-FORMATS-SPEC 1.0.4 sections 6.7, 7.2 to 7.5
 *          and 15, beside lane qp's vectors (./pot-vectors.test.ts): the plateau curve at every second of the 168-hour
 *          question's entry period against an independent computation and within 1 bp of the float curve, with section
 *          7.2's named weights; the weighted floors and the u128 products near `u64::MAX`; the sections' worked examples
 *          to the unit (63's pot, the late bot on round 3's and round 5's pots, 86's tie, 71's NobodyRight with its
 *          Turbo back at 80%, F-07's step, the guess's 10%). The differential test against today's two-sided vectors is
 *          ./pot-differential.test.ts. Needs no binary. Filter: `bun test tests/ -t "the pot's math in the SDK"`.
 * Version: 0.2.0 (Sprint 48's second pass: on the API aligned to lane qp's Rust)
 * Sprint:  48 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

const U = 1_000_000n; // one US$ in the examples' units
const HOUR = 3_600n;
/** Question 63's 168-hour pot: opens at 0, entries close at hour 144. */
const CLOSE = 144n * HOUR;
const w = (t: bigint) => R.curveWeight(0n, CLOSE, t);

/** An answer's book from its early amount and weighted amount (no late part), with on-time Turbo when given. */
const book = (pool: bigint, weighted = pool, turbo = 0n): R.AnswerBook => ({
  pool,
  late: 0n,
  turbo,
  lateTurbo: 0n,
  weighted,
  weightedTurbo: turbo,
});
/** A Loaf pot's input: fee 10%, cap 5%, one-sided 1%, share 1%, a prize of US$425, the opening fee US$75. */
const loaf = (sums: R.PotSums, over: Partial<R.PotInput> = {}): R.PotInput => ({
  verdict: { kind: "Decided" },
  sums,
  guess: false,
  prize: 425n * U,
  openingFee: 75n * U,
  sponsorPrize: 0n,
  feeBps: 1_000,
  feeCapBps: 500,
  oneSidedFeeBps: 100,
  creatorShareBps: 100,
  ...over,
});
const pot = (pools: bigint[], winners: number, over: Partial<R.PotInput> = {}) =>
  R.potSnapshot(
    loaf(
      R.answerSums(
        pools.map((x) => book(x)),
        winners,
      ),
      over,
    ),
  );

describe("the pot's math in the SDK", () => {
  test("the plateau curve: section 7.2's weights, every second against an independent computation", () => {
    const named = [0n, 72n * HOUR, 72n * HOUR + 1n, 84n * HOUR, 105n * HOUR, 120n * HOUR, 125n * HOUR].map(w);
    expect(named).toEqual([10_000n, 10_000n, 9_999n, 8_416n, 5_645n, 3_666n, 3_006n]);
    expect([w(143n * HOUR), w(CLOSE - 1n), w(CLOSE)]).toEqual([631n, 500n, 500n]);
    const [e, h] = [Number(CLOSE), Number(CLOSE) / 2];
    for (let t = 0; t <= e; t++) {
      const independent = t <= h ? 10_000 : 500 + Math.floor((9_500 * (e - t)) / (e - h));
      const got = Number(w(BigInt(t)));
      if (got !== independent) throw new Error(`second ${t}: ${got} against ${independent}`);
      const float = t <= h ? 1 : 0.05 + (0.95 * (e - t)) / (e - h);
      if (Math.abs(got - float * 10_000) >= 1) throw new Error(`second ${t}: ${got} is 1 bp or more off ${float}`);
    }
    for (const bad of [-1n, CLOSE + 1n]) expect(() => w(bad)).toThrow(R.BrotRefusal);
    expect(() => R.curveWeight(5n, 5n, 5n)).toThrow(R.BrotRefusal);
  });

  test("the weighted floors, and the u128 products near u64::MAX", () => {
    // The weighted floor binds only under 10,000 base units at 500 bps (round 5, F-7).
    const atEnd = [0n, 1n, 19n, 19_999n, 20_000n].map((x) => R.weightedAmount(x, 500n));
    expect(atEnd).toEqual([0n, 1n, 1n, 999n, 1_000n]);
    expect(R.weightedAmount(R.U64_MAX, 10_000n)).toBe(R.U64_MAX);
    expect(R.weightedAmount(R.U64_MAX, 631n)).toBe((R.U64_MAX * 631n) / 10_000n);
    expect(R.weightedShare(R.U64_MAX, R.U64_MAX, R.U64_MAX)).toBe(R.U64_MAX);
    for (const bad of [
      () => R.weightedShare(2n, 10n, 1n),
      () => R.weightedAmount(1n, 0n),
      () => R.weightedAmount(1n, 10_001n),
    ])
      expect(bad).toThrow(R.BrotRefusal);
  });

  test("63's pot, every join at the opening: ETH wins, fee min(70, 50) = 50, share 10", () => {
    const s = pot([400n * U, 300n * U, 200n * U, 100n * U], 0b0010);
    expect([s.mode, s.right, s.wrong, s.fee, s.share]).toEqual([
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
      const books = day0.map((x, i) => book(x * U + (i === 0 ? bot : 0n), x * U + (i === 0 ? botWeighted : 0n)));
      const s = R.potSnapshot(loaf(R.answerSums(books, 0b0001)));
      expect(s.distributable).toBe(dist * U);
      expect(R.weightedShare(botWeighted, s.distributable, s.weightedRight) / U).toBe(paid);
    }
  });

  test("86's tie: BONK and WIF win together, US$13.71 for US$10 and US$137.14 for US$100", () => {
    const s = pot([400n * U, 300n * U, 200n * U, 100n * U], 0b0011, { prize: 0n });
    expect([s.right, s.wrong, s.fee, s.share, s.distributable]).toEqual([
      700n * U,
      300n * U,
      30n * U,
      10n * U,
      960n * U,
    ]);
    expect(R.weightedShare(10n * U, s.distributable, s.weightedRight)).toBe(13_714_285n);
    expect(R.weightedShare(100n * U, s.distributable, s.weightedRight)).toBe(137_142_857n);
  });

  test("71's NobodyRight: Brot US$100, the creator US$10, US$890 back; the prize to its payer; Turbo back at 80%", () => {
    const books = [book(500n * U, 500n * U, 50n * U), book(300n * U), book(200n * U), book(0n), book(0n)];
    const sums = R.answerSums(books, 0b10000);
    const s = R.potSnapshot(loaf(sums));
    expect([s.mode, s.fee, s.share, s.distributable, s.toOpener]).toEqual([
      R.PotSettleMode.NobodyRight,
      100n * U,
      10n * U,
      890n * U,
      425n * U,
    ]);
    const rule = { ...s, oneSidedFeeBps: 100 };
    const entry = { amount: 500n * U, late: 0n, voucher: 0n, lateVoucher: 0n, weighted: 500n * U, won: false };
    expect(R.potEntryPayout(rule, entry, false).amount).toBe(445n * U);
    const turbo = R.potTurboSnapshot(s.mode, sums, 2_000);
    const back = R.potEntryTurbo(s.mode, false, turbo, 0n, { turbo: 50n * U, lateTurbo: 0n, weightedTurbo: 50n * U });
    expect(back).toBe(40n * U);
  });

  test("F-07's step: US$10,000 alone on A is OneSided; US$1 on B makes it NobodyRight", () => {
    expect(pot([10_000n * U, 0n, 0n], 0b100).mode).toBe(R.PotSettleMode.OneSided);
    const step = pot([10_000n * U, 1n * U, 0n], 0b100);
    expect([step.mode, step.fee, step.share]).toEqual([R.PotSettleMode.NobodyRight, 1_000_100_000n, 100_010_000n]);
    // Everyone right, and a losing side too small for the fees, are OneSided; no entry at all is a Refund.
    expect(pot([5n * U, 5n * U], 0b11).mode).toBe(R.PotSettleMode.OneSided);
    expect(pot([100n * U, 1n], 0b01).mode).toBe(R.PotSettleMode.OneSided);
    expect(pot([0n, 0n], 0b01).mode).toBe(R.PotSettleMode.Refund);
    // Early winning money with no weight (I25).
    const bad = { ...R.answerSums([book(5n), book(5n)], 0b01), weightedRight: 0n };
    expect(() => R.potSnapshot(loaf(bad))).toThrow("InvariantViolated");
  });

  test("the guess (rule CN): the nearest 30 of 300 wallets win, US$300 of US$2,100, each winning dollar about US$6.58", () => {
    const joins: R.GuessJoin[] = [
      ...Array.from({ length: 200 }, (_, i) => ({ guess: BigInt(i), amount: 10n * U })),
      ...Array.from({ length: 100 }, (_, i) => ({ guess: BigInt(1_000 + i), amount: 1n * U })),
    ].map((j) => ({ ...j, turbo: 0n, weighted: j.amount, weightedTurbo: 0n, counts: true }));
    const pass = R.emptyGuessSums();
    for (const j of joins) R.addGuessJoin(pass, j, 0n, 29n);
    expect([pass.stakeWithin, pass.countWithin, pass.countInside]).toEqual([300n * U, 30, 29]);
    expect(R.radiusVerdict(pass, 300)).toBe("Confirmed");
    const smaller = R.emptyGuessSums();
    for (const j of joins) R.addGuessJoin(smaller, j, 0n, 28n);
    expect(R.radiusVerdict(smaller, 300)).toBe("TooSmall");
    const sums = R.guessPotSums(pass, 2_100n * U, 0n, 0n, 0n);
    const s = R.potSnapshot(loaf(sums, { prize: 0n, guess: true }));
    expect([s.mode, s.fee, s.share, s.distributable]).toEqual([R.PotSettleMode.Split, 105n * U, 21n * U, 1_974n * U]);
    expect(R.weightedShare(1n * U, s.distributable, s.weightedRight)).toBe(6_580_000n);
  });
});
