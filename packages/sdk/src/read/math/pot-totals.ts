/**
 * Purpose: the sums a pot's snapshot reads (QUESTION-FORMATS-SPEC 1.0.4 sections 4.2, 6.7, 7.2, 7.3 and 7.4): from the
 *          Pot's per-answer books and a winners mask (a tie: their union), V and L (early money, the late parts out),
 *          V_w and the Turbo twins, the late total and how many answers hold money; a guess pot's from its pass's sums;
 *          and Brot's fee, capped at `fee_cap_bps` of the entries when someone is right, `ceil(10% × L)` when nobody is.
 *          Split from ./pot-snapshot.ts; built from the specification ahead of lane qp's Rust, which it will be pinned to.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 */
import { houseFee } from "./fees";
import { argU16, argU64, minBig, toU64, u128 } from "./integers";
import { bpsFloorWide } from "./rounding";

/** A pot's books, per answer (the Pot's `books`): `pool` and `turbo` include their late parts. */
export type PotBooksInput = {
  pool: readonly bigint[];
  late: readonly bigint[];
  turbo: readonly bigint[];
  lateTurbo: readonly bigint[];
  weighted: readonly bigint[];
  weightedTurbo: readonly bigint[];
};

/** A guess pot's winners, from its confirming pass (section 6.7). */
export type GuessSums = {
  stakeWithin: bigint;
  weightedWithin: bigint;
  turboWithin: bigint;
  weightedTurboWithin: bigint;
};

/** The answers' sums the snapshot reads. */
export type PotTotals = {
  earlyRight: bigint;
  earlyWrong: bigint;
  weightedRight: bigint;
  turboRight: bigint;
  turboWrong: bigint;
  weightedTurboRight: bigint;
  late: bigint;
  /** How many answers hold early money. */
  held: number;
};

const at = (xs: readonly bigint[], i: number) => argU64(xs[i] ?? 0n, "book");
const sum = (xs: readonly bigint[]) => xs.reduce((a, x) => toU64(a + x), 0n);

/** V, L, V_w and their Turbo twins for the winners `winners` (bit `i` for answer `i`) of `answers` answers. */
export function potTotals(books: PotBooksInput, winners: number, answers: number, guess?: GuessSums): PotTotals {
  if (!Number.isInteger(answers) || answers < 1 || answers > 8) throw new RangeError("a pot has 1 to 8 answers");
  const early: bigint[] = [];
  const onTime: bigint[] = [];
  for (let i = 0; i < answers; i++) {
    early.push(toU64(at(books.pool, i) - at(books.late, i)));
    onTime.push(toU64(at(books.turbo, i) - at(books.lateTurbo, i)));
  }
  const right = (i: number) => ((winners >>> i) & 1) === 1;
  const pick = (xs: readonly bigint[], won: boolean) => sum(xs.filter((_, i) => i < answers && right(i) === won));
  const late = sum(Array.from({ length: answers }, (_, i) => at(books.late, i)));
  const held = early.filter((x) => x > 0n).length;
  if (guess) {
    const all = sum(early);
    const allTurbo = sum(onTime);
    return {
      earlyRight: argU64(guess.stakeWithin, "stakeWithin"),
      earlyWrong: toU64(all - guess.stakeWithin),
      weightedRight: argU64(guess.weightedWithin, "weightedWithin"),
      turboRight: argU64(guess.turboWithin, "turboWithin"),
      turboWrong: toU64(allTurbo - guess.turboWithin),
      weightedTurboRight: argU64(guess.weightedTurboWithin, "weightedTurboWithin"),
      late,
      held,
    };
  }
  return {
    earlyRight: pick(early, true),
    earlyWrong: pick(early, false),
    weightedRight: pick(
      books.weighted.slice(0, answers).map((x) => argU64(x, "weighted")),
      true,
    ),
    turboRight: pick(onTime, true),
    turboWrong: pick(onTime, false),
    weightedTurboRight: pick(
      books.weightedTurbo.slice(0, answers).map((x) => argU64(x, "weighted")),
      true,
    ),
    late,
    held,
  };
}

/** Brot's fee on a pot: capped when someone is right, `ceil(10% × L)` when nobody is (section 7.4). */
export function potFee(earlyRight: bigint, earlyWrong: bigint, feeBps: number, feeCapBps: number, nobody: boolean) {
  argU64(earlyRight, "earlyRight");
  const fee = houseFee(earlyWrong, feeBps);
  const cap = bpsFloorWide(u128(earlyRight + earlyWrong), argU16(feeCapBps, "feeCapBps"));
  return nobody ? fee : minBig(fee, toU64(cap));
}
