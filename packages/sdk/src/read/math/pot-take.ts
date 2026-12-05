/**
 * Purpose: the snapshot `pot_finalize` takes (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.2, I25), as a function of
 *          the stored Pot and the Cake's winners: the books per answer, what they hold, the sums over the winners (or
 *          `refundSums`, which read no weight, for a void and the 30-day backstop), `potSnapshot` and the Turbo's, held to
 *          the books by `checkPotSnapshot` before anything is written. Mirrors
 *          programs/brot-markets/src/instructions/pots/finalize_rules.rs and math/pot_invariant.rs; pinned by
 *          tests/sdk/rust-bodies-pinned-50.ts. The page's "what each answer would pay" (./pot-pays.ts) runs on the same.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: the pot's settlement in the SDK)
 *
 * The prizes the snapshot sees: `prize_lamports` the opening prize, and `sponsor_pot`, the three sponsors' pot parts and
 * the creator's own prize's pot part (`prizes_pot`): a `Split` shares them in its distributable, every other mode returns
 * them. Brot's parts (`sponsor_brot`) are held to close and never in a payout.
 */
import type { Pot } from "../../idl/generated/accounts";
import { PotSettleMode } from "../../idl/generated/types";
import { VoidReason } from "../constants";
import { refuse } from "../errors";
import { toU64 } from "./integers";
import { booksOf } from "./pot-books";
import { checkPotParts, checkWinners, type Held } from "./pot-parts";
import { potSnapshot, type PotSnap, type PotVerdict } from "./pot-snapshot";
import { answerSums, refundSums, type AnswerBook, type PotSums } from "./pot-sums";
import { potTurboSnapshot } from "./pot-turbo";
import { potVoidClass } from "./pot-void";
import type { TurboSnapshot } from "./turbo";

export type { Held };

const sum = (xs: readonly bigint[]) => xs.reduce((a, b) => toU64(a + b), 0n);

/** The pot parts of every prize: the three sponsors' and the creator's own (`prizes_pot`). */
export const prizesPot = (p: Pick<Pot, "sponsors" | "creatorPrizeLamports">): bigint =>
  sum([p.creatorPrizeLamports, ...p.sponsors.map((s) => s.amount)]);

/** Brot's part of every prize, held to close (`prizes_brot`). */
export const prizesBrot = (p: Pick<Pot, "sponsors" | "creatorPrizeBrot">): bigint =>
  sum([p.creatorPrizeBrot, ...p.sponsors.map((s) => s.brotPart)]);

/** What the books hold in total (`held_of`). */
export function potHeld(p: Pot, books: readonly AnswerBook[] = booksOf(p)): Held {
  return {
    pool: sum(books.map((b) => b.pool)),
    turbo: sum(books.map((b) => b.turbo)),
    late: sum(books.map((b) => b.late)),
    lateTurbo: sum(books.map((b) => b.lateTurbo)),
    prize: p.prizeLamports,
    openingFee: p.openingFee,
    sponsorPot: prizesPot(p),
    sponsorBrot: prizesBrot(p),
  };
}

/** Everything in the books equals everything the Pot booked in (`books_equal_booked_in`, I25). */
export function booksEqualBookedIn(p: Pick<Pot, "snapshot">, h: Held): void {
  const total = sum([h.pool, h.turbo, h.prize, h.openingFee, h.sponsorPot, h.sponsorBrot]);
  if (total !== p.snapshot.bookedIn) refuse("InvariantViolated");
}

/** In equals out, in every mode (`check_pot_snapshot`); `InvariantViolated` otherwise. */
export function checkPotSnapshot(h: Held, snap: PotSnap, turbo: TurboSnapshot, feeBps: number): void {
  const inn = h.pool + h.turbo + h.prize + h.openingFee + h.sponsorPot + h.sponsorBrot;
  const split = snap.mode === PotSettleMode.Split || snap.mode === PotSettleMode.NobodyRight;
  const entries = split
    ? snap.distributable + h.late + turbo.distributable + h.lateTurbo + snap.share + turbo.fee
    : h.pool + h.turbo;
  const back = snap.mode === PotSettleMode.Split ? 0n : h.sponsorPot;
  const out = snap.brotKeeps + snap.toOpener + back + h.sponsorBrot + entries;
  if (inn !== out) refuse("InvariantViolated");
  // The sums close; each part is then held apart (pot_parts.rs).
  checkPotParts(h, snap, turbo, feeBps);
}

/** What the snapshot holds, once it passed the books' check (`Taken`). */
export type PotTaken = { snap: PotSnap; turbo: TurboSnapshot; sums: PotSums; reason: VoidReason; winners: number };

/** The snapshot of `p` on the Cake's `winners`, or of a void; `backstop` is the 30-day `MissedWindow` (`take`). */
export function potTake(p: Pot, winners: number, backstop: boolean): PotTaken {
  // The backstop reads all eight columns whatever `answer_count` says (a guess pot books in column 0; every column past the answers
  // is zero in any other pot): `all_columns`.
  const books = backstop ? booksOf({ books: p.books, answerCount: 8 }) : booksOf(p);
  // The 30-day backstop refunds whatever the pot booked (I27), so it comes before the refusal of a pot this build does not decide.
  if (books.length === 0 && !backstop) return refuse("InstructionNotBuilt");
  const held = potHeld(p, books);
  booksEqualBookedIn(p, held);
  const reason = backstop ? VoidReason.MissedWindow : (p.voidReason as VoidReason);
  let verdict: PotVerdict = { kind: "Decided" };
  let sums: PotSums;
  if (reason === VoidReason.None) {
    sums = answerSums(books, winners);
  } else {
    const voidClass = potVoidClass(reason);
    if (voidClass === null) return refuse("InvariantViolated");
    verdict = { kind: "Void", voidClass };
    sums = refundSums(books);
  }
  const snap = potSnapshot({
    verdict,
    sums,
    guess: false,
    prize: p.prizeLamports,
    openingFee: p.openingFee,
    sponsorPrize: held.sponsorPot,
    feeBps: p.feeBps,
    feeCapBps: p.feeCapBps,
    oneSidedFeeBps: p.oneSidedFeeBps,
    creatorShareBps: p.creatorShareBps,
  });
  const turbo = potTurboSnapshot(snap.mode, sums, p.turboFeeBps);
  // A void or the backstop carries no winner: the mask is zero.
  const mask = reason === VoidReason.None ? winners : 0;
  checkPotSnapshot(held, snap, turbo, p.feeBps);
  checkWinners(books, mask, snap);
  return { snap, turbo, sums, reason, winners: mask };
}

/** Whether the decided snapshot needs every join tallied: only a decided pot reads weights (`needs_tally`). */
export const potNeedsTally = (p: Pick<Pot, "voidReason">): boolean => p.voidReason === VoidReason.None;
