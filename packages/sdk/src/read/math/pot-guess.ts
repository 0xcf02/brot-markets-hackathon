/**
 * Purpose: a guess pot's radius pass (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 6.7 and 7.2; Q-21 [FD 2026-11-17]; Sprint 53's rule CN):
 *          each early join added within the radius tried, with the Turbo, weighted money and weighted Turbo within it and the
 *          COUNTING wallets within it and strictly inside it; the pass's verdict (`radiusVerdict`: the radius is confirmed when the
 *          counting wallets within reach a tenth of the counting wallets and those strictly inside do not); and, on the confirming
 *          pass, the guess's V, L, V_w and Turbo twins for the snapshot. Mirrors programs/brot-markets/src/math/pot_guess.rs; the Rust
 *          bodies are pinned by tests/sdk/rust-bodies-pinned-48.ts and -53.ts, and the vectors of tests/vectors/ are replayed to the unit.
 * Version: 0.4.0 (Sprint 53: the count band, rule CN; the radius moved to ./pot-guess-radius.ts; 0.3.0, Sprint 52: the band on weighted stake, rule (a);
 *          0.2.0, Sprint 48's second pass: aligned to lane qp's Rust, join by join with a three-way verdict; 0.1.0, the first pass's sums and
 *          confirmed flag, in ./pot-settle.ts)
 * Sprint:  48 (lane qw: the pot's math in the SDK); 52; 53
 *
 * PROVISIONAL (decisions D11 and D20, 2026-11-28): rule CN, which this mirror equals (it must equal the program's binary in this train), failed its red
 *          team and goes back to simulation; the band's rule is not chosen. The signature changes with it (a time-aware rule needs the joins' times,
 *          which `GuessStake` no longer carries), so build nothing more on `countMin`, `guessCounting`, `guessCountMinOf`, `countWithin` or `GuessJoin.counts`.
 *          (Sound under any band: the pass, the bracket, the candidates, the place and the flags.)
 *
 * "Reaches" is `wallets x 10,000 >= total x 1,000` (`GUESS_SHARE_BPS`), which on integers is `wallets >= ceil(total / 10)`; the distance is
 * `|guess - measured|` of two i128. Every wallet within the confirmed radius WINS, counting or not: the money sums below are the winners'.
 */
import { refuse } from "../errors";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { argI128, argU64 } from "./integers";
import { nests, potAdd, potSub, type PotSums } from "./pot-sums";
import { BPS_DENOMINATOR } from "./rounding";

const GUESS_SHARE_BPS = BigInt(QUESTION_CONSTANTS.GUESS_SHARE_BPS);
const U32_MAX = 0xffff_ffff;

/** The radius pass (`GuessSums`): early money within the radius with its twins, and the counting wallets within it and strictly inside it. */
export type GuessSums = {
  stakeWithin: bigint;
  turboWithin: bigint;
  weightedWithin: bigint;
  weightedTurboWithin: bigint;
  /** The counting wallets at distance at most the radius, and strictly less (u32 in the program). */
  countWithin: number;
  countInside: number;
};

/** One early join of the pass (`GuessJoin`): its entry's guess (i128), amount, Turbo and their weighted twins, and whether the wallet counts. */
export type GuessJoin = {
  guess: bigint;
  amount: bigint;
  turbo: bigint;
  weighted: bigint;
  weightedTurbo: bigint;
  counts: boolean;
};

/** A pass with nothing in it. */
export const emptyGuessSums = (): GuessSums => ({
  stakeWithin: 0n,
  turboWithin: 0n,
  weightedWithin: 0n,
  weightedTurboWithin: 0n,
  countWithin: 0,
  countInside: 0,
});

/** `|guess - measured|` as a u128 (`guess_distance`). */
export function guessDistance(guess: bigint, measured: bigint): bigint {
  const d = argI128(guess, "guess") - argI128(measured, "measured");
  return d < 0n ? -d : d;
}

/** Where a join lies against the radius tried: `Outside`, exactly `At` it, or `Inside` it (`Place`). */
export type GuessPlace = "Outside" | "At" | "Inside";

/** The count of a wallet, one more (`bump`: a u32 never passes its end). */
const bump = (count: number): number => (count >= U32_MAX ? refuse("MathOverflow") : count + 1);

/** Where the join lies against `radius` around `measured` (`guess_place`); the weights must nest in their amounts. */
export function guessPlace(join: GuessJoin, measured: bigint, radius: bigint): GuessPlace {
  [join.amount, join.turbo, join.weighted, join.weightedTurbo].forEach((x) => argU64(x, "amount"));
  nests(join.amount, join.weighted);
  nests(join.turbo, join.weightedTurbo);
  const distance = guessDistance(join.guess, measured);
  return distance > radius ? "Outside" : distance === radius ? "At" : "Inside";
}

/** Adds one early join to the pass at `radius` around `measured`, in place (`add_guess_join`, with `GuessSums::add_at`). */
export function addGuessJoin(sums: GuessSums, join: GuessJoin, measured: bigint, radius: bigint): void {
  const place = guessPlace(join, measured, radius);
  if (place === "Outside") return;
  sums.stakeWithin = potAdd(sums.stakeWithin, join.amount);
  sums.turboWithin = potAdd(sums.turboWithin, join.turbo);
  sums.weightedWithin = potAdd(sums.weightedWithin, join.weighted);
  sums.weightedTurboWithin = potAdd(sums.weightedTurboWithin, join.weightedTurbo);
  if (!join.counts) return;
  sums.countWithin = bump(sums.countWithin);
  if (place === "Inside") sums.countInside = bump(sums.countInside);
}

/** What a complete pass says of its radius (`RadiusVerdict`). */
export type RadiusVerdict = "Confirmed" | "TooSmall" | "TooLarge";

/** `wallets` reach `GUESS_SHARE_BPS` of `total` (`reaches`): `wallets x 10,000 >= total x 1,000`, that is `wallets >= ceil(total / 10)`. */
const reaches = (wallets: number, total: number): boolean =>
  BigInt(wallets) * BPS_DENOMINATOR >= BigInt(total) * GUESS_SHARE_BPS;

/**
 * The band is full when the counting wallets within the radius reach `GUESS_SHARE_BPS` of the pot's counting wallets `total` and those
 * strictly inside do not (`radius_verdict`, Sprint 53, rule CN): **the ONE place that says so**, in the SDK as in the program. A pot with
 * no counting wallet has no band to find and every radius confirms it. A change of the band's rule is this function and the vectors' columns.
 */
export function radiusVerdict(sums: GuessSums, total: number): RadiusVerdict {
  if (!Number.isInteger(total) || total < 0 || total > U32_MAX) return refuse("MathOverflow");
  if (sums.countInside > sums.countWithin || sums.countWithin > total) return refuse("MathOverflow");
  if (total === 0) return "Confirmed";
  if (!reaches(sums.countWithin, total)) return "TooSmall";
  return reaches(sums.countInside, total) ? "TooLarge" : "Confirmed";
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
