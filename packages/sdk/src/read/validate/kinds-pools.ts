/**
 * Purpose: rows 2 and 3 for the pool and curve counters (QUESTION-FORMATS-SPEC 1.0.6 sections 3.3 and 6.1; Sprint 53's kinds
 *          11, 13 and 14), in the program's order with its errors: kind 11, `DammV2FeesAtLeast`
 *          (programs/brot-markets/src/readers/damm_v2_fees.rs), kind 12, `AmmLockedLpAtLeast` (amm_locked_lp.rs), kind 13, `ClmmFeesAtLeast` (clmm_fees.rs; all three through
 *          counter_at_least.rs) and kind 14, `DbcGraduatedWithin` (dbc_within.rs). Called by ./kinds.ts `validateKind`.
 * Version: 0.2.1 (Sprint 54, fix round: kind 5's `validateGraduation` moved here from ./kinds.ts, beside kind 14's `validateDbcWithin`; 0.2.0, kind 12 back, kind 11's and kind 13's new rows; 0.1.0)
 * Sprint:  54 (lane qw)
 *
 * Kinds 11 and 13: the counter's own read first (its owner, size, discriminator, wrapped-SOL side, and for kind 11 the fee
 * mode), then the target is not met (`TargetAlreadyTouched`), a counter can reach it (a u64: `AnswerImpossibleAtBirth`) and it is
 * at least the minimum distance above (`TargetTooClose`). Kind 14's target is the window H in seconds and its deadline is the
 * window's END, exactly [lane qp-b's rule of Sprint 54; Sprint 53's program accepted the 300 seconds from the end too].
 */
import { refuse } from "../errors";
import { MIN_DISTANCE_BPS } from "../constants";
import { ammLockedLp, clmmSolFeesAtBirth, dammSolProtocolFeesAtBirth } from "../chain/pool-counters";
import { curveGraduated, openingThreshold, readCurvePool } from "../chain/dbc";
import { launchOf, requireStartedByTime, windowEnd } from "../chain/dbc-window";
import { minDistance } from "../chain/price-rules";
import { i128, U64_MAX } from "../math/integers";
import { QUESTION_CONSTANTS as C } from "../questions-constants";

/** What kinds 11, 13 and 14 read at opening (`CreationContext`'s fields they use; ./kinds.ts's `KindContext` has them all). */
export type PoolKindContext = {
  metric: { address: string; owner: string; data: Uint8Array };
  target: bigint;
  deadlineAt: bigint;
  clock: { unixTimestamp: bigint };
  /** Kind 14: the account after the nine slots (the pool's `PoolConfig`) as fetched, or `null` when none. */
  curveConfig: { address: string; owner: string; data: Uint8Array } | null;
  /** Kind 14: the build's floor on the curve's threshold (`DBC_MIN_GRADUATION_LAMPORTS`). */
  dbcMinGraduationLamports: bigint;
};

/** Rows 2 and 3 and the target's reach for a counter read as `value` (`counter_at_least::validate`). */
export function validateCounter(value: bigint, target: bigint, bps: number): void {
  if (target <= value) refuse("TargetAlreadyTouched");
  if (target > U64_MAX) refuse("AnswerImpossibleAtBirth");
  if (target < i128(value + minDistance(value, bps))) refuse("TargetTooClose");
}

/** Kind 11: the pool's protocol fees on its wrapped-SOL side, a live pool whose SOL counter can move by the deadline. */
export function validateDammFees(ctx: PoolKindContext): void {
  const value = dammSolProtocolFeesAtBirth(ctx.metric.owner, ctx.metric.data, ctx.deadlineAt);
  validateCounter(value, ctx.target, C.MIN_DISTANCE_BPS_DAMM_FEES);
}

/** Kind 13: a CLMM-shaped pool's fee total on its wrapped-SOL side, a pool whose swap is enabled and (Raydium's program) that opens by the deadline. */
export function validateClmmFees(ctx: PoolKindContext): void {
  validateCounter(
    clmmSolFeesAtBirth(ctx.metric.owner, ctx.metric.data, ctx.deadlineAt),
    ctx.target,
    C.MIN_DISTANCE_BPS_CLMM_FEES,
  );
}

/** Kind 12: a Meteora older-AMM pool's locked LP, in LP units. */
export function validateAmmLocked(ctx: PoolKindContext): void {
  validateCounter(ammLockedLp(ctx.metric.owner, ctx.metric.data), ctx.target, C.MIN_DISTANCE_BPS_AMM_LOCK);
}

/**
 * Kind 14: kind 5's pool and config rows; a launch set by time; a window of a minute to a year; the curve not completed; the
 * window not over; the deadline the window's end; at least `MIN_DISTANCE_BPS.dbc` of the threshold still missing.
 */
export function validateDbcWithin(ctx: PoolKindContext): void {
  const pool = readCurvePool(ctx.metric.owner, ctx.metric.data);
  if (ctx.curveConfig === null) throw new RangeError("DbcGraduatedWithin needs the pool's config account");
  const threshold = openingThreshold(pool, ctx.curveConfig, ctx.dbcMinGraduationLamports);
  requireStartedByTime(ctx.curveConfig.data);
  const end = windowEnd(launchOf(ctx.metric.data), ctx.target);
  if (curveGraduated(pool)) refuse("TargetAlreadyTouched");
  if (end <= ctx.clock.unixTimestamp) refuse("AnswerImpossibleAtBirth");
  if (ctx.deadlineAt !== end) refuse("WindowOutOfRange");
  if (threshold - pool.quoteReserve < minDistance(threshold, MIN_DISTANCE_BPS.dbc)) refuse("TargetTooClose");
}

/**
 * `dbc_graduation::validate_at_creation`: the pool; its own config, priced in SOL, at least the floor; the target at
 * the threshold; a curve still open with at least 10% of the threshold missing. The program refuses a missing config
 * with `NotEnoughAccountKeys`, which has no code: the SDK's builder always passes it, so here it is the caller's error.
 */
export function validateGraduation(ctx: PoolKindContext): void {
  const pool = readCurvePool(ctx.metric.owner, ctx.metric.data);
  if (ctx.curveConfig === null) throw new RangeError("DbcGraduated needs the pool's config account");
  const threshold = openingThreshold(pool, ctx.curveConfig, ctx.dbcMinGraduationLamports);
  if (ctx.target !== threshold) refuse("TargetNotThreshold");
  if (curveGraduated(pool)) refuse("TargetAlreadyTouched");
  const missing = threshold - pool.quoteReserve;
  if (missing < minDistance(threshold, MIN_DISTANCE_BPS.dbc)) refuse("TargetTooClose");
}
