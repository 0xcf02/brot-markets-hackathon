/**
 * Purpose: what each answer of an open pot would pay if it won (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2, 7.7 and 14,
 *          R-2): the page shows every answer equally, an empty one included, with what a unit entered now would receive
 *          if that answer won. The figure is the program's own snapshot (`potSnapshot`) and payout (`potEntryPayout`) on
 *          the pot's books as they stand, with a hypothetical entry of one unit added to the answer at the weight its
 *          own time earns (`curveWeight`); nothing is invented, so the same functions that settle the pot say it.
 *          `potStanding` is the pot's whole picture: each answer's money, what it would pay, the mode it would settle in.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: the pot's page)
 *
 * A guess pot has no answers to list (Sprint 52). The prizes are the snapshot's: the opening prize and the pot parts of the
 * sponsors' and the creator's own (`prizesPot`, as `pot_finalize` reads them). A pot past its entry close adds no
 * hypothetical entry: `pays` is 0 (a unit entered "now" cannot join) and `pot` is what the books would share as they stand.
 */
import { PotSettleMode } from "../../idl/generated/types";
import type { Pot } from "../../idl/generated/accounts";
import { booksOf } from "./pot-books";
import { prizesPot } from "./pot-take";
import { answerBit, answerSums } from "./pot-sums";
import { potEntryPayout } from "./pot-payout";
import { potSnapshot } from "./pot-snapshot";
import { curveWeight, weightedAmount } from "./pot-weight";

/** One answer of the page: its money and what a unit entered now would receive if it won. */
export type PotStandingRow = {
  answer: number;
  /** Early money on the answer, in lamports or USDC units (late joins are not early). */
  money: bigint;
  /** Nobody has any early money on it. */
  empty: boolean;
  /** The mode the pot would settle in if this answer won, with a unit entered now on it. */
  mode: PotSettleMode;
  /**
   * What the unit entered now would receive if the answer won (the entry's whole payout, in the same unit): exact on an
   * empty answer, where a lone winner receives the whole pot whatever its weight; a floor on any other, whose money
   * already there is taken at full weight (the tally weighs it only once the question resolves).
   */
  pays: bigint;
  /** The pot the winners share if this answer won, with the unit in (`distributable`; zero when nothing is split). */
  pot: bigint;
};

/**
 * What `unit` (one SOL in lamports, or one USDC in units) entered on `answer` at chain time `now` would receive if
 * that answer won, the answers' books as they stand; the pot's own snapshot decides the mode.
 */
export function potStandingRow(pot: Pot, answer: number, now: bigint, unit: bigint): PotStandingRow {
  // `pot_tally` weighs each join only after the question resolves: while the pot is open every `weighted` column is
  // zero, so the money already there is taken at full weight, which can only lower the figure (it is a floor).
  const books = booksOf(pot).map((b) => ({ ...b, weighted: b.pool - b.late, weightedTurbo: b.turbo - b.lateTurbo }));
  const mine = books[answer];
  if (mine === undefined) throw new RangeError(`the pot has no answer ${answer}`);
  const open = now < pot.entriesCloseAt;
  const w = open
    ? weightedAmount(unit, curveWeight(pot.opensAt, pot.entriesCloseAt, now < pot.opensAt ? pot.opensAt : now))
    : 0n;
  const money = mine.pool - mine.late;
  const joined = open
    ? books.map((b, i) => (i === answer ? { ...b, pool: b.pool + unit, weighted: b.weighted + w } : b))
    : books;
  const sums = answerSums(joined, answerBit(answer));
  const snap = potSnapshot({
    verdict: { kind: "Decided" },
    sums,
    guess: false,
    prize: pot.prizeLamports,
    openingFee: pot.openingFee,
    sponsorPrize: prizesPot(pot),
    feeBps: pot.feeBps,
    feeCapBps: pot.feeCapBps,
    oneSidedFeeBps: pot.oneSidedFeeBps,
    creatorShareBps: pot.creatorShareBps,
  });
  const rule = {
    mode: snap.mode,
    weightedRight: snap.weightedRight,
    wrong: snap.wrong,
    distributable: snap.distributable,
    oneSidedFeeBps: pot.oneSidedFeeBps,
  };
  const pays = open
    ? potEntryPayout(rule, { amount: unit, late: 0n, voucher: 0n, lateVoucher: 0n, weighted: w, won: true }, false)
        .amount
    : 0n;
  return { answer, money, empty: money === 0n, mode: snap.mode, pays, pot: snap.distributable };
}

/** Every answer's row, in the question's own order: never sorted, never hidden by money (R-2). */
export function potStanding(pot: Pot, now: bigint, unit: bigint): PotStandingRow[] {
  return Array.from({ length: pot.answerCount }, (_, answer) => potStandingRow(pot, answer, now, unit));
}

/** F-07: every entry sits on one answer, so the pot would settle one-sided and Brot's fee is only the 1% (§7.2). */
export function potSitsOnOneAnswer(pot: Pick<Pot, "books" | "answerCount">): boolean {
  const early = booksOf(pot).filter((b) => b.pool - b.late > 0n);
  return early.length === 1;
}
