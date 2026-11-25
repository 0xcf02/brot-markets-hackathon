/**
 * Purpose: what a pot join's `min_return_bps` is held to (QUESTION-FORMATS-SPEC 1.0.5 sections 7.1 and 7.2;
 *          programs/brot-markets/src/math/pot_estimate.rs `pot_estimate_bps`): a true floor on the return of the amount,
 *          in bps of it, if its answer wins, weighing the join by its own time (`weighted`, the curve's weighted amount at
 *          the join's time), on the pot as it stands after the join, with the answers added up and the pot's capped fee.
 *          In the first half of the entry period the weight is the amount and the figure is the best case; later it falls
 *          with the curve. tests/sdk/contract-pot-open.test.ts pins the body to the Rust source.
 * Version: 0.2.0 (the fix round: the join's own weight, ORCH 2026-11-25; 0.1.0, by money at full weight)
 * Sprint:  49 (lane qw: the pot in the SDK)
 */
import { refuse } from "../errors";
import { oneSidedFee } from "./fees";
import { argU64, toU64 } from "./integers";
import { creatorShare, distributable } from "./payout";
import { potFee } from "./pot-fee";
import { BPS_DENOMINATOR, mulDivFloor } from "./rounding";

/** The pot as a join would leave it, seen from the joined answer (`JoinedAnswer`). */
export type JoinedAnswer = {
  /** The entry being added now. */
  amount: bigint;
  /** The entry's weighted amount at its own time (`weightedAmount`): at most `amount`, above zero. */
  weighted: bigint;
  /** The joined answer's pool after the entry. */
  answerAfter: bigint;
  /** Every other answer's pool, summed. */
  others: bigint;
  /** The opening prize and the sponsors' pot parts: the creator's own prize is left out, as `pools_after` leaves it. */
  prizes: bigint;
  feeBps: number;
  feeCapBps: number;
  oneSidedFeeBps: number;
  creatorShareBps: number;
  /** The baker is the pot's first baker (exempt from the one-sided fee). */
  isFirst: boolean;
};

/** `pot_estimate_bps`: the return in bps of `amount`, rounded down; `MathOverflow` for 0, above `answerAfter`, or past u64. */
export function potEstimateBps(pot: JoinedAnswer): bigint {
  [pot.amount, pot.weighted, pot.answerAfter, pot.others, pot.prizes].forEach((value) => argU64(value, "amount"));
  if (pot.amount === 0n || pot.amount > pot.answerAfter || pot.weighted === 0n || pot.weighted > pot.amount)
    refuse("MathOverflow");
  let returned: bigint;
  if (pot.others === 0n) {
    returned = toU64(pot.amount - oneSidedFee(pot.amount, pot.oneSidedFeeBps, pot.isFirst));
  } else {
    const [right, wrong] = [pot.answerAfter, pot.others];
    const fee = potFee(right, wrong, pot.feeBps, pot.feeCapBps, false);
    const share = creatorShare(right, wrong, pot.prizes, fee, pot.creatorShareBps);
    const pool = distributable(right, wrong, pot.prizes, fee, share.fromPot);
    const weight = toU64(right - pot.amount + pot.weighted);
    returned = mulDivFloor(pool, pot.weighted, weight);
  }
  return mulDivFloor(returned, BPS_DENOMINATOR, pot.amount);
}
