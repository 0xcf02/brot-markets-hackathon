/**
 * Purpose: the SDK's 30-day backstop needs no tally (packages/sdk/src/read/math/pot-sums.ts `refundSums`,
 *          pot-snapshot.ts, pot-payout.ts, pot-turbo.ts), the same cases as the Rust's
 *          programs/brot-markets/tests/pot_backstop.rs (lane qp's fix round, red team RT-1; Sprint 48's fix round for
 *          lane qw, diff audit M-1): untallied books pass `answerSums` and no decided snapshot; `refundSums` reads every
 *          answer's early money as L with its Turbo and no weight; the house-failure void returns the prize and the
 *          opening fee; an untallied entry and its Turbo come back whole; and the holders count stops at a u8's 255.
 *          Needs no binary. Filter: `bun test tests/ -t "the backstop's refund in the SDK"`.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

const SOL = 1_000_000_000n;

const book = (over: Partial<R.AnswerBook>): R.AnswerBook => ({
  pool: 0n,
  late: 0n,
  turbo: 0n,
  lateTurbo: 0n,
  weighted: 0n,
  weightedTurbo: 0n,
  ...over,
});
/** Answer 0 with 1 SOL, answer 1 with 3 SOL and 0.2 SOL of Turbo; `pot_tally` has read neither. */
const BOOKS = [book({ pool: SOL }), book({ pool: 3n * SOL, turbo: SOL / 5n })];
const input = (verdict: R.PotVerdict, sums: R.PotSums): R.PotInput => ({
  verdict,
  sums,
  guess: false,
  prize: 425n * SOL,
  openingFee: 75n * SOL,
  sponsorPrize: 0n,
  feeBps: 1_000,
  feeCapBps: 500,
  oneSidedFeeBps: 100,
  creatorShareBps: 100,
});

describe("the backstop's refund in the SDK", () => {
  test("untallied books reach the backstop's refund and no decided snapshot", () => {
    const sums = R.answerSums(BOOKS, 0b01);
    expect([sums.right, sums.wrong, sums.weightedRight, sums.holders]).toEqual([SOL, 3n * SOL, 0n, 2]);
    // A decided pot needs its tally: early winning money with no weight is refused.
    expect(() => R.potSnapshot(input({ kind: "Decided" }, sums))).toThrow("InvariantViolated");
    // The backstop (MissedWindow, a house failure): every entry whole, the prize and the opening fee back.
    const backstop = R.refundSums(BOOKS);
    expect([backstop.right, backstop.wrong, backstop.turboWrong, backstop.late]).toEqual([0n, 4n * SOL, SOL / 5n, 0n]);
    expect([backstop.weightedRight, backstop.weightedTurboRight, backstop.holders]).toEqual([0n, 0n, 2]);
    const snap = R.potSnapshot(input({ kind: "Void", voidClass: "HouseFailure" }, backstop));
    expect([snap.mode, snap.toOpener, snap.brotKeeps]).toEqual([R.PotSettleMode.Refund, 500n * SOL, 0n]);
    // A weighted sum above its money still never passes, tallied or not.
    expect(() => R.answerSums([book({ pool: SOL, weighted: SOL + 1n })], 1)).toThrow("MathOverflow");
  });

  test("an untallied entry and its Turbo come back whole; one late part per answer", () => {
    const rule: R.PotEntryRule = {
      mode: R.PotSettleMode.Refund,
      weightedRight: 0n,
      wrong: 0n,
      distributable: 0n,
      oneSidedFeeBps: 100,
    };
    const entry = (amount: bigint, late: bigint, voucher: bigint): R.PotEntryAmounts => ({
      amount,
      late,
      voucher,
      lateVoucher: 0n,
      weighted: 0n,
      won: false,
    });
    expect(R.potEntryPayout(rule, entry(SOL, 0n, 0n), false)).toEqual({
      amount: SOL,
      oneSidedFee: 0n,
      voucherToFee: 0n,
    });
    const vouched = R.potEntryPayout(rule, entry(2n * SOL, SOL, (2n * SOL) / 3n), false);
    expect([vouched.amount + vouched.voucherToFee, vouched.oneSidedFee]).toEqual([2n * SOL, 0n]);
    const snap = R.potTurboSnapshot(R.PotSettleMode.Refund, R.refundSums([]), 2_000);
    const turbo = { turbo: SOL / 5n, lateTurbo: 0n, weightedTurbo: 0n };
    expect(R.potEntryTurbo(R.PotSettleMode.Refund, false, snap, 0n, turbo)).toBe(SOL / 5n);
    // Under any other mode the same untallied entry does not nest.
    expect(() => R.potEntryPayout({ ...rule, mode: R.PotSettleMode.OneSided }, entry(SOL, 0n, 0n), false)).toThrow(
      "MathOverflow",
    );
    const late = R.refundSums([book({ pool: 2n * SOL, late: SOL }), book({ pool: SOL, late: SOL })]);
    expect([late.wrong, late.late, late.holders]).toEqual([SOL, 2n * SOL, 1]);
  });

  test("the holders count stops where the Rust's u8 does", () => {
    const many = (n: number) => Array.from({ length: n }, () => book({ pool: 1n }));
    expect(R.refundSums(many(255)).holders).toBe(255);
    expect(() => R.refundSums(many(256))).toThrow("MathOverflow");
    expect(R.refundSums(many(256).map((b, i) => (i === 0 ? { ...b, late: 1n } : b))).holders).toBe(255);
  });
});
