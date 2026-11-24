/**
 * Purpose: the pot's time weight (QUESTION-FORMATS-SPEC 1.0.4 section 7.2, R-1 and D-1 [FD 2026-11-17]): the plateau
 *          curve P05, full weight until half of the entry period, then falling linearly to 500 bps at the entries'
 *          close, and a join's weighted amount with its two floors (a weight of at least 1, and a non-zero amount's
 *          weighted amount of at least 1 lamport, so V_w > 0 exactly when V > 0, I25). Built from the specification's
 *          integer formula and the program's constants (`constants/questions.rs` `WEIGHT_FULL_BPS`, `WEIGHT_END_BPS`,
 *          `WEIGHT_FLOOR_BPS`), ahead of lane qp's `math/` file, which it will be pinned to.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 *
 * ```text
 * E = entries_close_at − opens_at, H = floor(E ÷ 2), t = the join's Clock time − opens_at, 0 ≤ t ≤ E
 * w = 10,000                                           when t ≤ H
 * w = max(1, 500 + floor(9,500 × (E − t) ÷ (E − H)))   when t > H
 * weighted = 0 for a zero amount, else max(1, floor(amount × w ÷ 10,000))     amount × w in u128
 * ```
 * A join outside `0 ≤ t ≤ E` is not an early join (a late one comes back whole and is never weighted): it is refused
 * with `MathOverflow` [PROP], as every other input the math cannot take.
 */
import { refuse } from "../errors";
import { QUESTION_CONSTANTS as C } from "../questions-constants";
import { argI64, argU64, toU64, u128 } from "./integers";
import { BPS_DENOMINATOR, checkedBps, divFloor } from "./rounding";

/** `WEIGHT_FULL_BPS`, `WEIGHT_END_BPS`, `WEIGHT_FLOOR_BPS` (constants/questions.rs, held by contract-questions). */
export const POT_WEIGHT = {
  fullBps: C.WEIGHT_FULL_BPS,
  endBps: C.WEIGHT_END_BPS,
  floorBps: C.WEIGHT_FLOOR_BPS,
} as const;

/** The plateau curve's weight, in bps, of a join at `joinAt` in a pot open from `opensAt` to `entriesCloseAt`. */
export function potWeightBps(joinAt: bigint, opensAt: bigint, entriesCloseAt: bigint): number {
  [joinAt, opensAt, entriesCloseAt].forEach((t) => argI64(t, "time"));
  const e = entriesCloseAt - opensAt;
  const t = joinAt - opensAt;
  if (e < 0n || t < 0n || t > e) return refuse("MathOverflow");
  const h = e / 2n;
  if (t <= h) return POT_WEIGHT.fullBps;
  const fall = BigInt(POT_WEIGHT.fullBps - POT_WEIGHT.endBps);
  const w = BigInt(POT_WEIGHT.endBps) + divFloor(fall * (e - t), e - h);
  return Number(w < BigInt(POT_WEIGHT.floorBps) ? BigInt(POT_WEIGHT.floorBps) : w);
}

/** A join's weighted amount: zero for zero, else `max(1, floor(amount × w ÷ 10,000))`, the product in u128. */
export function weightedAmount(amount: bigint, weightBps: number): bigint {
  argU64(amount, "amount");
  const w = checkedBps(weightBps);
  if (amount === 0n) return 0n;
  const weighted = toU64(divFloor(u128(amount * w), BPS_DENOMINATOR));
  return weighted === 0n ? 1n : weighted;
}
