/**
 * Purpose: what a guess pot's join holds its `min_return_bps` to (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52 [PROP of lane qp]; mirrors
 *          programs/brot-markets/src/instructions/pots/join_guess.rs `estimate_bps`): a guess pot has no "answer" whose return can be
 *          priced, since the band of winners is not known before the value is measured, so the floor is the worst the band can be
 *          given the guess lies in it: the lesser of the money back less the one-sided fee (the first baker pays none) and the join's
 *          own weighted amount, in bps of the amount, rounded down. A floor that holds whatever the band's rule is. The page may say
 *          only this: a figure is for the amount typed, and it is a floor ("at least"), never what the join will pay.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { argU64 } from "./integers";
import { oneSidedFee } from "./fees";
import { BPS_DENOMINATOR, mulDivFloor } from "./rounding";
import { refuse } from "../errors";

/** `estimate_bps` of a guess join (module documentation). */
export function guessEstimateBps(amount: bigint, weighted: bigint, oneSidedFeeBps: number, isFirst: boolean): bigint {
  argU64(amount, "amount");
  argU64(weighted, "weighted");
  const fee = oneSidedFee(amount, oneSidedFeeBps, isFirst);
  if (fee > amount) return refuse("MathOverflow");
  const back = amount - fee;
  return mulDivFloor(back < weighted ? back : weighted, BPS_DENOMINATOR, amount);
}
