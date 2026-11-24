/**
 * Purpose: what one pot entry is paid, its Turbo, and the guess's sums (QUESTION-FORMATS-SPEC 1.0.4 sections 6.7, 7.2,
 *          7.4 and 7.5): a winner's Split payout by weighted value (`floor(weighted on W × distributable ÷ V_w)`) and a
 *          `NobodyRight` return by money (`floor(early × distributable ÷ L)`); the winning Turbo shared by the same
 *          weights as the entries (T_W's weighted twin), the losing Turbo
 *          pro rata when nothing won is Turbo (today's empty-winner rule, also `NobodyRight`'s, so it comes back at 80%),
 *          the whole Turbo in `OneSided` and `Refund`, the late Turbo whole in every mode; and a guess pot's pass: each
 *          guess's distance from the measured value, the early stake, Turbo and weighted twins within the radius and the
 *          stake strictly inside it, and whether the radius is confirmed (`GUESS_SHARE_BPS`, 10% of the early stake,
 *          reached within and not inside). Built from the specification ahead of lane qp's `math/` files.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 *
 * "Reaches 10%" is compared by cross-multiplication, `stake × 10,000 ≥ early × 1,000`, so no rounding enters [PROP].
 */
import { PotSettleMode } from "../../idl/generated/types";
import { refuse } from "../errors";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { argI128, argU64, toU64, u128 } from "./integers";
import { BPS_DENOMINATOR, mulDivFloor } from "./rounding";
import type { TurboSnapshot } from "./turbo";
import type { GuessSums } from "./pot-totals";

/** `GUESS_SHARE_BPS` (constants/questions.rs, held by contract-questions): the winners reach 10% of the early stake. */
const GUESS_SHARE_BPS = BigInt(QUESTION_CONSTANTS.GUESS_SHARE_BPS);

/** One entry's Turbo: on-time on the winning answers (and its weighted twin), on-time on the others, and late. */
export type PotEntryTurbo = { onRight: bigint; weightedOnRight: bigint; onWrong: bigint; late: bigint };

/** What one entry's Turbo returns under the pot's mode (module documentation). */
export function potEntryTurbo(
  mode: PotSettleMode,
  snap: TurboSnapshot,
  weightedTurboRight: bigint,
  entry: PotEntryTurbo,
): bigint {
  [entry.onRight, entry.weightedOnRight, entry.onWrong, entry.late, weightedTurboRight].forEach((x) =>
    argU64(x, "turbo"),
  );
  if (mode === PotSettleMode.OneSided || mode === PotSettleMode.Refund)
    return toU64(toU64(entry.onRight + entry.onWrong) + entry.late);
  let share = 0n;
  if (snap.winning > 0n) {
    if (entry.weightedOnRight > weightedTurboRight) return refuse("MathOverflow");
    share = mulDivFloor(entry.weightedOnRight, snap.distributable, weightedTurboRight);
  } else if (snap.losing > 0n) {
    if (entry.onWrong > snap.losing) return refuse("MathOverflow");
    share = mulDivFloor(entry.onWrong, snap.distributable, snap.losing);
  }
  return toU64(share + entry.late);
}

/** One guess as the pass reads it: the guess, and its entry's early stake, Turbo and weighted twins. */
export type GuessEntry = { guess: bigint; early: bigint; turbo: bigint; weighted: bigint; weightedTurbo: bigint };

/** `|guess − measured|`, both i128, as a u128. */
export function guessDistance(guess: bigint, measured: bigint): bigint {
  const d = argI128(guess, "guess") - argI128(measured, "measured");
  return u128(d < 0n ? -d : d);
}

/** The pass's sums at `radius`: within (distance ≤ radius) and the stake strictly inside (distance < radius). */
export function guessSums(
  entries: readonly GuessEntry[],
  measured: bigint,
  radius: bigint,
): GuessSums & { stakeInside: bigint } {
  const s = { stakeWithin: 0n, stakeInside: 0n, turboWithin: 0n, weightedWithin: 0n, weightedTurboWithin: 0n };
  for (const e of entries) {
    [e.early, e.turbo, e.weighted, e.weightedTurbo].forEach((x) => argU64(x, "amount"));
    const d = guessDistance(e.guess, measured);
    if (d > radius) continue;
    s.stakeWithin = toU64(s.stakeWithin + e.early);
    s.turboWithin = toU64(s.turboWithin + e.turbo);
    s.weightedWithin = toU64(s.weightedWithin + e.weighted);
    s.weightedTurboWithin = toU64(s.weightedTurboWithin + e.weightedTurbo);
    if (d < radius) s.stakeInside = toU64(s.stakeInside + e.early);
  }
  return s;
}

/** `stake` reaches 10% of the early stake `early`. */
export const guessShareReached = (stake: bigint, early: bigint): boolean =>
  u128(argU64(stake, "stake") * BPS_DENOMINATOR) >= u128(argU64(early, "early") * GUESS_SHARE_BPS);

/** The radius is confirmed: the stake within it reaches the share, and the stake strictly inside it does not. */
export const guessRadiusConfirmed = (stakeWithin: bigint, stakeInside: bigint, early: bigint): boolean =>
  early > 0n && guessShareReached(stakeWithin, early) && !guessShareReached(stakeInside, early);

/** A winning entry's payout on a Split: `floor(its weighted early money on W × distributable ÷ V_w)`. */
export function potSplitPayout(weightedOnRight: bigint, distributableLamports: bigint, weightedRight: bigint): bigint {
  [weightedOnRight, distributableLamports, weightedRight].forEach((x) => argU64(x, "amount"));
  if (weightedOnRight > weightedRight) return refuse("MathOverflow");
  return mulDivFloor(weightedOnRight, distributableLamports, weightedRight);
}

/** An entry's return on `NobodyRight`: `floor(its early money × distributable ÷ L)`, money unweighted. */
export function potNobodyRightRefund(early: bigint, distributableLamports: bigint, earlyWrong: bigint): bigint {
  [early, distributableLamports, earlyWrong].forEach((x) => argU64(x, "amount"));
  if (early > earlyWrong) return refuse("MathOverflow");
  return mulDivFloor(early, distributableLamports, earlyWrong);
}
