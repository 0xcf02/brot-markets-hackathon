/**
 * Purpose: what a pot join's `min_return_bps` is held to (QUESTION-FORMATS-SPEC 1.0.5 sections 7.1 and 7.2;
 *          programs/brot-markets/src/math/pot_estimate.rs `pot_estimate_bps`): the return of the amount, in bps of it, if
 *          its answer wins alone on the pot as it stands after the join, today's estimate with the answers added up and
 *          the pot's capped fee. By money, every join at full weight: no weight is on the books before `pot_tally`
 *          reads the joins, so a join in the falling half of the entry period returns less, by its weight.
 *          tests/sdk/contract-pot-open.test.ts pins the body to the Rust source.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot in the SDK)
 */
import { refuse } from "../errors";
import { oneSidedFee } from "./fees";
import { argU64, toU64 } from "./integers";
import { creatorShare, distributable, splitPayout } from "./payout";
import { potFee } from "./pot-fee";
import { BPS_DENOMINATOR, mulDivFloor } from "./rounding";

/** The pot as a join would leave it, seen from the joined answer (`JoinedAnswer`). */
export type JoinedAnswer = {
  /** The entry being added now. */
  amount: bigint;
  /** The joined answer's pool after the entry. */
  answerAfter: bigint;
  /** Every other answer's pool, summed. */
  others: bigint;
  /** The opening prize and the sponsors' pot parts. */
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
  [pot.amount, pot.answerAfter, pot.others, pot.prizes].forEach((value) => argU64(value, "amount"));
  if (pot.amount === 0n || pot.amount > pot.answerAfter) refuse("MathOverflow");
  let returned: bigint;
  if (pot.others === 0n) {
    returned = toU64(pot.amount - oneSidedFee(pot.amount, pot.oneSidedFeeBps, pot.isFirst));
  } else {
    const [right, wrong] = [pot.answerAfter, pot.others];
    const fee = potFee(right, wrong, pot.feeBps, pot.feeCapBps, false);
    const share = creatorShare(right, wrong, pot.prizes, fee, pot.creatorShareBps);
    returned = splitPayout(pot.amount, distributable(right, wrong, pot.prizes, fee, share.fromPot), right);
  }
  return mulDivFloor(returned, BPS_DENOMINATOR, pot.amount);
}
