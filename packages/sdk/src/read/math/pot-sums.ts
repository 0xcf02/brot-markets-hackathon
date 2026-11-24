/**
 * Purpose: the sums a pot's snapshot reads (QUESTION-FORMATS-SPEC 1.0.4 sections 4.2, 7.2, 7.3 and 7.5): V, L and V_w
 *          over the winning answers of a pot's books, ties as the union of the tied answers (Q-19 [FD 2026-11-16]),
 *          with the Turbo's twins (a guess pot's come from ./pot-guess.ts). Mirrors
 *          programs/brot-markets/src/math/pot_sums.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK, second pass)
 *
 * Every sum is checked; fields that do not nest (a late part above its pool, a weighted sum above its early money, a
 * weighted sum of zero on early money or the reverse, a winner past the answers) are `MathOverflow`.
 */
import { refuse } from "../errors";
import { argU64, toU64 } from "./integers";

/** One answer's books (section 4.2's columns), late parts included in `pool` and `turbo` (`AnswerBook`). */
export type AnswerBook = {
  pool: bigint;
  late: bigint;
  turbo: bigint;
  lateTurbo: bigint;
  weighted: bigint;
  weightedTurbo: bigint;
};

/** What the snapshot reads (`PotSums`): V, L, V_w, the Turbo's T_W, T_L and weighted T_W, the late parts, holders. */
export type PotSums = {
  right: bigint;
  wrong: bigint;
  weightedRight: bigint;
  turboRight: bigint;
  turboWrong: bigint;
  weightedTurboRight: bigint;
  late: bigint;
  lateTurbo: bigint;
  /** How many answers hold early money (a guess pot counts its one answer). */
  holders: number;
};

export const potAdd = (a: bigint, b: bigint): bigint => toU64(a + b);
export const potSub = (a: bigint, b: bigint): bigint => toU64(a - b);

/** A weighted sum against its early money: never above it, and zero exactly when it is (I25; `nests`). */
export function nests(early: bigint, weighted: bigint): void {
  if (weighted > early || (early === 0n) !== (weighted === 0n)) refuse("MathOverflow");
}

/** Bit `i`, for answer `i` (0 to 7; `answer_bit`). */
export function answerBit(i: number): number {
  if (!Number.isInteger(i) || i < 0) throw new RangeError("an answer is a usize");
  return i < 8 ? 1 << i : refuse("MathOverflow");
}

/** The sums over `books` with `winners` (bit `i` for answer `i`); at most 8 answers (`answer_sums`). */
export function answerSums(books: readonly AnswerBook[], winners: number): PotSums {
  if (!Number.isInteger(winners) || winners < 0 || winners > 0xff) throw new RangeError("winners is a u8");
  if (books.length > 8) return refuse("MathOverflow");
  const all = (1 << books.length) - 1;
  if ((winners & ~all) !== 0) return refuse("MathOverflow");
  const s: PotSums = {
    right: 0n,
    wrong: 0n,
    weightedRight: 0n,
    turboRight: 0n,
    turboWrong: 0n,
    weightedTurboRight: 0n,
    late: 0n,
    lateTurbo: 0n,
    holders: 0,
  };
  books.forEach((b, i) => {
    Object.values(b).forEach((x) => argU64(x, "book"));
    const [early, earlyTurbo] = [potSub(b.pool, b.late), potSub(b.turbo, b.lateTurbo)];
    nests(early, b.weighted);
    nests(earlyTurbo, b.weightedTurbo);
    s.late = potAdd(s.late, b.late);
    s.lateTurbo = potAdd(s.lateTurbo, b.lateTurbo);
    if (early > 0n) s.holders += 1;
    if ((winners & answerBit(i)) !== 0) {
      s.right = potAdd(s.right, early);
      s.weightedRight = potAdd(s.weightedRight, b.weighted);
      s.turboRight = potAdd(s.turboRight, earlyTurbo);
      s.weightedTurboRight = potAdd(s.weightedTurboRight, b.weightedTurbo);
    } else {
      s.wrong = potAdd(s.wrong, early);
      s.turboWrong = potAdd(s.turboWrong, earlyTurbo);
    }
  });
  return s;
}
