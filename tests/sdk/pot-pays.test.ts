/**
 * Purpose: what each answer of an open pot would pay (`potStanding`, QUESTION-FORMATS-SPEC 1.0.5 sections 7.2, 7.7 and
 *          14, R-2): every answer in the question's own order, an empty one included, each by the program's own snapshot
 *          and payout on the books with a unit entered now at its own time's weight; the F-07 case (every entry on one
 *          answer); a pot past its entry close; an answer the pot does not have. Needs no binary.
 *          Filter: `bun test tests/ -t "what an answer would pay"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { sampleBytes } from "../brot/idl";

const UNIT = 1_000_000n;
const OPENS = 1_000n;
const CLOSES = OPENS + 518_400n;

/** A pot of `money.length` answers, early money per answer, at full weight, the Loaf's rates and a US$425 prize. */
function pot(money: bigint[], fields: Partial<R.Pot> = {}): R.Pot {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  const decoded = R.decodePot({ owner: R.PROGRAM_ID, data: bytes });
  const eight = (f: (i: number) => bigint) => Array.from({ length: 8 }, (_, i) => f(i));
  return {
    ...decoded,
    status: R.Status.Open,
    answerCount: money.length,
    opensAt: OPENS,
    entriesCloseAt: CLOSES,
    prizeLamports: 425n * UNIT,
    openingFee: 75n * UNIT,
    creatorPrizeLamports: 0n,
    creatorPrizeBrot: 0n,
    sponsors: decoded.sponsors.map((s) => ({ ...s, amount: 0n })),
    feeBps: 1_000,
    feeCapBps: 500,
    creatorShareBps: 100,
    oneSidedFeeBps: 100,
    books: {
      pool: eight((i) => money[i] ?? 0n),
      late: eight(() => 0n),
      turbo: eight(() => 0n),
      lateTurbo: eight(() => 0n),
      voucher: eight(() => 0n),
      lateVoucher: eight(() => 0n),
      weighted: eight((i) => money[i] ?? 0n),
      weightedTurbo: eight(() => 0n),
    },
    ...fields,
  };
}

describe("what an answer would pay", () => {
  test("every answer in the question's order, an empty one included, by the program's own snapshot", () => {
    const p = pot([400n * UNIT, 300n * UNIT, 200n * UNIT, 0n]);
    const rows = R.potStanding(p, OPENS, UNIT);
    expect(rows.map((r) => r.answer)).toEqual([0, 1, 2, 3]);
    expect(rows.map((r) => r.empty)).toEqual([false, false, false, true]);
    expect(rows.every((r) => r.mode === R.PotSettleMode.Split)).toBe(true);
    // The empty answer's lone entry receives the whole pot: the zebra (7.2), which is what the page tells.
    expect(rows[3]!.pays).toBe(rows[3]!.pot);
    // A unit on a crowded answer receives its weighted share of what its own winning leaves.
    const crowded = rows[0]!;
    expect(crowded.pays).toBeGreaterThan(UNIT);
    expect(crowded.pays).toBeLessThan(rows[3]!.pays);
    // By hand: V = 1, L = 900, fee min(ceil(90), floor(901 x 5%) = 45) = 45, share 1% of the entries, prize 425.
    expect(rows[3]!.pot).toBeGreaterThan(1_271n * UNIT);
    expect(rows[3]!.pot).toBeLessThan(1_273n * UNIT);
  });

  test("the money on an answer never sorts or hides it: the order is the pot's, whatever the money", () => {
    const rows = R.potStanding(pot([1n * UNIT, 900n * UNIT, 0n, 5n * UNIT]), OPENS, UNIT);
    expect(rows.map((r) => r.answer)).toEqual([0, 1, 2, 3]);
    expect(rows.map((r) => r.money)).toEqual([1n * UNIT, 900n * UNIT, 0n, 5n * UNIT]);
  });

  test("the weight falls with the join's time: the same unit pays less near the close", () => {
    const p = pot([400n * UNIT, 300n * UNIT, 200n * UNIT, 100n * UNIT]);
    const early = R.potStandingRow(p, 0, OPENS, UNIT).pays;
    const late = R.potStandingRow(p, 0, CLOSES - 1n, UNIT).pays;
    expect(late).toBeLessThan(early);
    expect(R.potStandingRow(p, 0, OPENS - 500n, UNIT).pays).toBe(early);
  });

  test("F-07: every entry on one answer settles one-sided, and a unit on another answer splits", () => {
    const p = pot([10_000n * UNIT, 0n, 0n]);
    expect(R.potSitsOnOneAnswer(p)).toBe(true);
    const rows = R.potStanding(p, OPENS, UNIT);
    expect(rows[0]!.mode).toBe(R.PotSettleMode.OneSided);
    expect(rows[1]!.mode).toBe(R.PotSettleMode.Split);
    expect(R.potSitsOnOneAnswer(pot([1n, 1n, 0n]))).toBe(false);
    expect(R.potSitsOnOneAnswer(pot([0n, 0n, 0n]))).toBe(false);
  });

  test("a pot past its entry close adds no entry: nothing more to join, so what a unit pays is zero", () => {
    const rows = R.potStanding(pot([400n * UNIT, 300n * UNIT, 200n * UNIT, 0n]), CLOSES, UNIT);
    expect(rows.map((r) => r.pays)).toEqual([0n, 0n, 0n, 0n]);
    expect(rows[0]!.pot).toBeGreaterThan(0n);
  });

  test("an answer the pot does not have is refused", () => {
    expect(() => R.potStandingRow(pot([UNIT, UNIT]), 2, OPENS, UNIT)).toThrow("no answer 2");
  });
});
