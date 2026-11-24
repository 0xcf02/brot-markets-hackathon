/**
 * Purpose: a guess pot's radius pass (QUESTION-FORMATS-SPEC 1.0.4 sections 4.2, 6.7 and 7.2; Q-21 [FD 2026-11-17]):
 *          each early join added within the radius tried and strictly inside it, with the Turbo, weighted money and
 *          weighted Turbo within it; the pass's verdict against `GUESS_SHARE_BPS` of the early money; and, on the
 *          confirming pass, the guess's V, L, V_w and Turbo twins for the snapshot. Mirrors
 *          programs/brot-markets/src/math/pot_guess.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.2.0 (Sprint 48's second pass: aligned to lane qp's Rust, join by join with a three-way verdict; 0.1.0, the
 *          first pass's sums and confirmed flag, in ./pot-settle.ts)
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 *
 * "Reaches" is `stake × 10,000 ≥ early × 1,000`, in u128; the distance is `|guess − measured|` of two i128.
 */
import { refuse } from "../errors";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { argI128, argU64 } from "./integers";
import { nests, potAdd, potSub, type PotSums } from "./pot-sums";
import { BPS_DENOMINATOR } from "./rounding";

const GUESS_SHARE_BPS = BigInt(QUESTION_CONSTANTS.GUESS_SHARE_BPS);

/** The radius pass (`GuessSums`): early money within the radius and strictly inside it, and within it the twins. */
export type GuessSums = {
  stakeWithin: bigint;
  stakeInside: bigint;
  turboWithin: bigint;
  weightedWithin: bigint;
  weightedTurboWithin: bigint;
};

/** One early join of the pass (`GuessJoin`): its entry's guess (i128), amount, Turbo and their weighted twins. */
export type GuessJoin = { guess: bigint; amount: bigint; turbo: bigint; weighted: bigint; weightedTurbo: bigint };

/** A pass with nothing in it. */
export const emptyGuessSums = (): GuessSums => ({
  stakeWithin: 0n,
  stakeInside: 0n,
  turboWithin: 0n,
  weightedWithin: 0n,
  weightedTurboWithin: 0n,
});

/** `|guess − measured|` as a u128 (`guess_distance`). */
export function guessDistance(guess: bigint, measured: bigint): bigint {
  const d = argI128(guess, "guess") - argI128(measured, "measured");
  return d < 0n ? -d : d;
}

/** Adds one early join to the pass at `radius` around `measured`, in place (`add_guess_join`). */
export function addGuessJoin(sums: GuessSums, join: GuessJoin, measured: bigint, radius: bigint): void {
  [join.amount, join.turbo, join.weighted, join.weightedTurbo].forEach((x) => argU64(x, "amount"));
  nests(join.amount, join.weighted);
  nests(join.turbo, join.weightedTurbo);
  const distance = guessDistance(join.guess, measured);
  if (distance < radius) sums.stakeInside = potAdd(sums.stakeInside, join.amount);
  if (distance <= radius) {
    sums.stakeWithin = potAdd(sums.stakeWithin, join.amount);
    sums.turboWithin = potAdd(sums.turboWithin, join.turbo);
    sums.weightedWithin = potAdd(sums.weightedWithin, join.weighted);
    sums.weightedTurboWithin = potAdd(sums.weightedTurboWithin, join.weightedTurbo);
  }
}

/** What a complete pass says of its radius (`RadiusVerdict`). */
export type RadiusVerdict = "Confirmed" | "TooSmall" | "TooLarge";

/** `stake` reaches `GUESS_SHARE_BPS` of `early` (`reaches`). */
const reaches = (stake: bigint, early: bigint): boolean => stake * BPS_DENOMINATOR >= early * GUESS_SHARE_BPS;

/** The pass's verdict against the pot's early money (`radius_verdict`). */
export function radiusVerdict(sums: GuessSums, early: bigint): RadiusVerdict {
  argU64(early, "early");
  if (sums.stakeInside > sums.stakeWithin || sums.stakeWithin > early) return refuse("MathOverflow");
  if (!reaches(sums.stakeWithin, early)) return "TooSmall";
  return reaches(sums.stakeInside, early) ? "TooLarge" : "Confirmed";
}

/** A guess pot's sums on its confirming pass: W the entries within the radius, L the rest (`guess_pot_sums`). */
export function guessPotSums(
  pass: GuessSums,
  early: bigint,
  earlyTurbo: bigint,
  late: bigint,
  lateTurbo: bigint,
): PotSums {
  [early, earlyTurbo, late, lateTurbo].forEach((x) => argU64(x, "amount"));
  nests(pass.stakeWithin, pass.weightedWithin);
  nests(pass.turboWithin, pass.weightedTurboWithin);
  return {
    right: pass.stakeWithin,
    wrong: potSub(early, pass.stakeWithin),
    weightedRight: pass.weightedWithin,
    turboRight: pass.turboWithin,
    turboWrong: potSub(earlyTurbo, pass.turboWithin),
    weightedTurboRight: pass.weightedTurboWithin,
    late,
    lateTurbo,
    holders: early > 0n ? 1 : 0,
  };
}
