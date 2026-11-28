/**
 * Purpose: a guess pot's radius pass (QUESTION-FORMATS-SPEC 1.0.4 sections 4.2, 6.7 and 7.2; Q-21 [FD 2026-11-17]):
 *          each early join added within the radius tried and strictly inside it, with the Turbo, weighted money and
 *          weighted Turbo within it; the pass's verdict against `GUESS_SHARE_BPS` of the early money; and, on the
 *          confirming pass, the guess's V, L, V_w and Turbo twins for the snapshot. Mirrors
 *          programs/brot-markets/src/math/pot_guess.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.3.0 (Sprint 52: the band on weighted stake, rule (a); the right radius; 0.2.0, Sprint 48's second pass: aligned to lane qp's Rust, join by join with a three-way verdict; 0.1.0, the
 *          first pass's sums and confirmed flag, in ./pot-settle.ts)
 * Sprint:  48 (lane qw: the pot's math in the SDK); 52
 *
 * "Reaches" is `stake × 10,000 ≥ early × 1,000`, in u128; the distance is `|guess − measured|` of two i128.
 */
import { refuse } from "../errors";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { argI128, argU64 } from "./integers";
import { curveWeight, weightedAmount } from "./pot-weight";
import { nests, potAdd, potSub, type PotSums } from "./pot-sums";
import { BPS_DENOMINATOR } from "./rounding";

const GUESS_SHARE_BPS = BigInt(QUESTION_CONSTANTS.GUESS_SHARE_BPS);

/** The radius pass (`GuessSums`): early money within the radius and strictly inside it, and within it the twins. */
export type GuessSums = {
  stakeWithin: bigint;
  stakeInside: bigint;
  /** The weighted early stake strictly inside the radius: what the band is judged on (Sprint 52, rule (a)). */
  weightedInside: bigint;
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
  weightedInside: 0n,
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
  if (distance < radius) {
    sums.stakeInside = potAdd(sums.stakeInside, join.amount);
    sums.weightedInside = potAdd(sums.weightedInside, join.weighted);
  }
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

/**
 * The band is full when the weighted early stake within the radius reaches `GUESS_SHARE_BPS` of the pot's weighted early stake
 * `weightedTotal` and the weighted stake strictly inside does not (`radius_verdict`, Sprint 52, rule (a)): **the ONE place that says
 * so**, in the SDK as in the program. A change of the band's rule is this function, its caller's second argument and the vectors' column.
 */
export function radiusVerdict(sums: GuessSums, weightedTotal: bigint): RadiusVerdict {
  argU64(weightedTotal, "weighted total");
  if (
    sums.weightedInside > sums.weightedWithin ||
    sums.weightedWithin > weightedTotal ||
    sums.stakeInside > sums.stakeWithin
  )
    return refuse("MathOverflow");
  // A pot with nothing to find (no weighted stake at all) is settled at once, inside the verdict as in the program's `something_to_find`
  // (Sprint 53, red team L2): nobody has to call it apart.
  if (weightedTotal === 0n) return "Confirmed";
  if (!reaches(sums.weightedWithin, weightedTotal)) return "TooSmall";
  return reaches(sums.weightedInside, weightedTotal) ? "TooLarge" : "Confirmed";
}

/** One entry of a guess pot as the public data gives it: its guess and its early weighted stake. */
export type GuessStake = { guess: bigint; weighted: bigint };

/**
 * An entry's early weighted stake from its joins (`PotJoined.amount` and `.joined_at`): each join's amount times its curve weight at
 * its time, floored and at least 1 (`weighted_amount`), a late join (at or after `infoAt` when it is not zero; always zero for a
 * guess, which records no event) left out. `opensAt` and `entriesCloseAt` are the pot's.
 */
export function guessEntryWeighted(
  joins: readonly { amount: bigint; joinedAt: bigint }[],
  opensAt: bigint,
  entriesCloseAt: bigint,
  infoAt = 0n,
): bigint {
  return joins.reduce((sum, j) => {
    if (infoAt !== 0n && j.joinedAt >= infoAt) return sum;
    return potAdd(sum, weightedAmount(j.amount, curveWeight(opensAt, entriesCloseAt, j.joinedAt)));
  }, 0n);
}

/**
 * The RIGHT radius of a guess pot, which the keeper claims in `cake_resolve` (public data only): the least distance
 * `|guess - measured|` at which the cumulative weighted early stake of the entries at or inside it reaches the share of the total,
 * i.e. the radius `radiusVerdict` confirms. `0n` for a pot with no early money (`Confirmed` at once, any radius). It walks the
 * entries by distance, a whole distance at a time (everyone at the boundary is included), and checks the answer with
 * `radiusVerdict` itself, so a change of the band's rule changes only that function.
 */
export function rightGuessRadius(entries: readonly GuessStake[], measured: bigint): bigint {
  const total = entries.reduce((sum, e) => potAdd(sum, e.weighted), 0n);
  if (total === 0n) return 0n;
  const distances = [...new Set(entries.map((e) => guessDistance(e.guess, measured)))].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  for (const radius of distances) {
    const sums = emptyGuessSums();
    for (const e of entries)
      addGuessJoin(
        sums,
        { guess: e.guess, amount: e.weighted, turbo: 0n, weighted: e.weighted, weightedTurbo: 0n },
        measured,
        radius,
      );
    if (radiusVerdict(sums, total) === "Confirmed") return radius;
  }
  return refuse("MathOverflow");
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
