/**
 * Purpose: a pot join's time weight (QUESTION-FORMATS-SPEC 1.0.4 section 7.2; R-1 [FD 2026-11-17], D-1; P05 kept on
 *          short pots [FD 2026-11-24, option 1]): the curve's weight in basis points from the join's time
 *          (`curveWeight`) and the join's weighted amount with round 4's floors (`weightedAmount`). Mirrors
 *          programs/brot-markets/src/math/pot_weight.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.2.0 (Sprint 48's second pass: aligned to lane qp's Rust, `curve_weight` and `weighted_amount`; 0.1.0, the
 *          first pass, from the specification, was ./pot-curve.ts)
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 *
 * ```text
 * E = entries_close_at − opens_at,  H = floor(E ÷ 2),  t = joined_at − opens_at,  0 ≤ t ≤ E
 * w = 10,000                                              when t ≤ H
 * w = max(1, 500 + floor(9,500 × (E − t) ÷ (E − H)))      when t > H
 * weighted = max(1, floor(amount × w ÷ 10,000)) for an amount above zero, 0 for none
 * ```
 * The times are i64, computed as i128 (a bigint holds both). An entry period of no length, a time outside it, and a
 * weight of 0 or above 10,000 are `MathOverflow`.
 */
import { refuse } from "../errors";
import { QUESTION_CONSTANTS as C } from "../questions-constants";
import { argI64, argU64, toU64 } from "./integers";

/** `WEIGHT_FULL_BPS`, `WEIGHT_END_BPS`, `WEIGHT_FLOOR_BPS` (constants/questions.rs, held by contract-questions). */
export const POT_WEIGHT = {
  fullBps: BigInt(C.WEIGHT_FULL_BPS),
  endBps: BigInt(C.WEIGHT_END_BPS),
  floorBps: BigInt(C.WEIGHT_FLOOR_BPS),
} as const;
const W = POT_WEIGHT;

/** The weight of a join at `joinedAt` in a pot open from `opensAt` to `entriesCloseAt`, in bps (`curve_weight`). */
export function curveWeight(opensAt: bigint, entriesCloseAt: bigint, joinedAt: bigint): bigint {
  [opensAt, entriesCloseAt, joinedAt].forEach((t) => argI64(t, "time"));
  const period = entriesCloseAt - opensAt;
  const t = joinedAt - opensAt;
  if (period <= 0n || t < 0n || t > period) return refuse("MathOverflow");
  const knee = period / 2n;
  if (t <= knee) return W.fullBps;
  const drop = ((W.fullBps - W.endBps) * (period - t)) / (period - knee);
  const weight = toU64(W.endBps + drop);
  return weight > W.floorBps ? weight : W.floorBps;
}

/** `max(1, floor(amount × weight ÷ 10,000))` for an amount above zero, 0 for none (`weighted_amount`). */
export function weightedAmount(amount: bigint, weight: bigint): bigint {
  argU64(amount, "amount");
  argU64(weight, "weight");
  if (weight < W.floorBps || weight > W.fullBps) return refuse("MathOverflow");
  if (amount === 0n) return 0n;
  const scaled = toU64((amount * weight) / W.fullBps);
  return scaled > 1n ? scaled : 1n;
}
