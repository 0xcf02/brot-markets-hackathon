/**
 * Purpose: rows 2 and 3 for the house-demonstration readers of Sprint 54 (QUESTION-FORMATS-SPEC 1.0.8 sections 3.3 and 6.1), in the
 *          program's order with its errors: kind 15, `PepperGraduated` (programs/brot-markets/src/readers/pepper_graduated.rs), kind
 *          17, `KaminoVaultFeesAtLeast` (kamino_vault_fees.rs) and kind 18, `HubBurnedAtLeast` (hub_burned.rs; the last two through
 *          counter_at_least.rs). Called by ./kinds.ts `validateKind`. Kind 16 is not here: the program keeps it closed.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 *
 * Kind 15: the curve's own read first (owner, size, discriminator, a phase or paused byte past its range), then the target is the
 * curve's `cpmm_seed_lamports` (`TargetNotThreshold`), the curve has not completed (`TargetAlreadyTouched`: full or graduated), it
 * is not paused (`AnswerImpossibleAtBirth`) and at least 10% of the threshold is still missing (`TargetTooClose`). Kinds 17 and 18:
 * the counter's read (kind 17 first refuses a vault that charges no performance fee, `AnswerImpossibleAtBirth`), then the same three
 * rows as kinds 11 and 13.
 */
import { refuse } from "../errors";
import {
  hubBurnedTotal,
  kaminoPerformanceFeesAtBirth,
  MIN_DISTANCE_BPS_HOUSE,
  pepperCompleted,
  readPepperCurve,
} from "../chain/house-readers";
import { minDistance } from "../chain/price-rules";
import { validateCounter, type PoolKindContext } from "./kinds-pools";

/** Kind 15: the curve's threshold is the target, the curve is open and unpaused, and a tenth of the threshold is still to come. */
export function validatePepperGraduated(ctx: PoolKindContext): void {
  const curve = readPepperCurve(ctx.metric.owner, ctx.metric.data);
  if (ctx.target !== curve.cpmmSeed) refuse("TargetNotThreshold");
  if (pepperCompleted(curve)) refuse("TargetAlreadyTouched");
  if (curve.paused) refuse("AnswerImpossibleAtBirth");
  if (curve.cpmmSeed - curve.realSol < minDistance(curve.cpmmSeed, MIN_DISTANCE_BPS_HOUSE.pepper))
    refuse("TargetTooClose");
}

/** Kind 17: a Kamino vault's performance fees, for a vault that charges any. */
export function validateKaminoVaultFees(ctx: PoolKindContext): void {
  const value = kaminoPerformanceFeesAtBirth(ctx.metric.owner, ctx.metric.data);
  validateCounter(value, ctx.target, MIN_DISTANCE_BPS_HOUSE.kaminoVault);
}

/** Kind 18: the hub's burned total. */
export function validateHubBurned(ctx: PoolKindContext): void {
  validateCounter(hubBurnedTotal(ctx.metric.owner, ctx.metric.data), ctx.target, MIN_DISTANCE_BPS_HOUSE.hubBurn);
}
