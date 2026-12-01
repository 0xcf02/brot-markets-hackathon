/**
 * Purpose: rows 2 and 3 of TP 3.4.10 (and the epoch kinds' part of row 5) for each kind that opens:
 *          the metric account fits the kind and the target is neither met nor too close, refused with
 *          the program's errors in the program's order. Mirrors each reader's `validate_at_creation`
 *          (programs/brot-markets/src/readers/*.rs); kinds 9 and 10 in ./kinds-questions.ts, kinds 11, 13 and 14 in
 *          ./kinds-pools.ts; kinds 15, 17 and 18 in ./kinds-house.ts; kind 6, retired, and kind 16, not open, are refused (`ReaderKindNotOpen`) as
 *          `readers/expansion.rs` refuses them.
 * Version: 0.1.7 (Sprint 54: kinds 15, 17 and 18; 0.1.6, kinds 11, 13 and 14; 0.1.5, Sprint 46: kinds 9 and 10; 0.1.4, Sprint 44: kind 6 retired, kinds 9 to 19 not built; 0.1.3,
 *          Sprint 43: the eighth kind, `PoolPriceAverage`, in ./pool-price.ts; 0.1.2, the seventh, `CheckinMirror`;
 *          0.1.1: the sixth, `DbcGraduated`, and its curve config)
 * Sprint:  05 (SDK); 43; 44; 46; 54
 */
import { refuse } from "../errors";
import { Direction, MIN_DISTANCE_BPS, PRICE_RULES, ReaderKind } from "../constants";
import { i128 } from "../math/integers";
import { readLockedLiquidity, readMint, readStakePool, readVoteAccount } from "../chain/accounts";
import { curveGraduated, openingThreshold, readCurvePool } from "../chain/dbc";
import { checkEpochForOpening, type EpochSchedule } from "../chain/epoch";
import {
  checkCloseTarget,
  checkFreshAndTight,
  checkPriceTarget,
  minDistance,
  postedWithin,
} from "../chain/price-rules";
import { readPriceUpdate } from "../chain/price-update";
import { validateClockAtLeast, validateStakeShare } from "./kinds-questions";
import { validateAmmLocked, validateClmmFees, validateDammFees, validateDbcWithin } from "./kinds-pools";
import { validateHubBurned, validatePepperGraduated, validateKaminoVaultFees } from "./kinds-house";
import { viewCake } from "../cake";
import { cakeFresh } from "./cake-opening";
import { validatePoolOpening, type PoolOpening } from "./pool-price";

/** What a reader is handed at opening (`CreationContext`). */
export type KindContext = {
  kind: ReaderKind;
  /** The metric account as fetched; an absent account reads as owned by the System Program, empty. */
  metric: { address: string; owner: string; data: Uint8Array };
  /** The address the price kind requires: the sponsored account of the feed. */
  sponsoredAddress: string | null;
  feedId: Uint8Array;
  direction: Direction;
  target: bigint;
  /** The join-time price age the campaign will copy (`campaign_max_age`). */
  maxAge: number;
  epoch: bigint;
  deadlineAt: bigint;
  clock: { unixTimestamp: bigint; slot: bigint; epoch: bigint };
  epochSchedule: EpochSchedule;
  /** `StakeAtLeast`, `StakeShareAtLeast`: the vote account's stake in the current epoch (RPC `getVoteAccounts`). */
  voteStake: bigint | null;
  /** `StakeShareAtLeast` (Sprint 46): the cluster's total stake in the current epoch, when known. */
  clusterStake: bigint | null;
  /** `DbcGraduated`: the account after the nine slots (the pool's `PoolConfig`) as fetched, or `null` when none. */
  curveConfig: { address: string; owner: string; data: Uint8Array } | null;
  /** `DbcGraduated`: the build's floor on the curve's threshold (`DBC_MIN_GRADUATION_LAMPORTS`). */
  dbcMinGraduationLamports: bigint;
  /** The build the opening is checked against is the mainnet one (`PriceAtClose` opens in every other build). */
  mainnetBuild?: boolean;
  /** `PoolPriceAverage`: what its opening reads beside the pool (Sprint 43), `null` for every other kind. */
  pool: Omit<PoolOpening, "pool" | "direction" | "target" | "now" | "deadlineAt"> | null;
};

/** Rows 2 and 3 for `ctx.kind`; returns the price exponent to store (0 for the other kinds). */
export function validateKind(ctx: KindContext): number {
  switch (ctx.kind) {
    case ReaderKind.PriceTouch:
      return validatePrice(ctx);
    case ReaderKind.PriceAtClose:
      return validatePrice(ctx, "close");
    case ReaderKind.SupplyAtMost:
      validateSupply(ctx);
      return 0;
    case ReaderKind.DammV2LockedAtLeast:
      validateAbove(readLockedLiquidity(ctx.metric.owner, ctx.metric.data), ctx.target, MIN_DISTANCE_BPS.damm);
      return 0;
    case ReaderKind.StakePoolTvlAtLeast:
      validateStakePool(ctx);
      return 0;
    case ReaderKind.StakeAtLeast:
      validateVoteStake(ctx);
      return 0;
    case ReaderKind.DbcGraduated:
      validateGraduation(ctx);
      return 0;
    // Sprint 44: retired (spec section 7.10); every build refuses it at its reader's step, whatever the switches say.
    case ReaderKind.CheckinMirror:
      return refuse("ReaderKindNotOpen");
    case ReaderKind.PoolPriceAverage:
      if (ctx.pool === null) throw new RangeError("PoolPriceAverage needs its opening's pool context");
      validatePoolOpening({
        ...ctx.pool,
        pool: ctx.metric,
        direction: ctx.direction,
        target: ctx.target,
        now: ctx.clock.unixTimestamp,
        deadlineAt: ctx.deadlineAt,
      });
      return 0;
    // Sprint 46: the Clock and the stake share (readers/expansion.rs), the devnet build's.
    case ReaderKind.ClockAtLeast:
      validateClockAtLeast(ctx);
      return 0;
    case ReaderKind.StakeShareAtLeast:
      validateStakeShare(ctx);
      return 0;
    // Sprint 54: the pool and curve counters (readers/{damm_v2_fees,clmm_fees,dbc_within}.rs), the devnet build's.
    case ReaderKind.DammV2FeesAtLeast:
      validateDammFees(ctx);
      return 0;
    case ReaderKind.AmmLockedLpAtLeast:
      validateAmmLocked(ctx);
      return 0;
    case ReaderKind.ClmmFeesAtLeast:
      validateClmmFees(ctx);
      return 0;
    case ReaderKind.DbcGraduatedWithin:
      validateDbcWithin(ctx);
      return 0;
    // Sprint 54: the house-demonstration readers (readers/{pepper_graduated,kamino_vault_fees,hub_burned}.rs). Kind 16 stays closed.
    case ReaderKind.PepperGraduated:
      validatePepperGraduated(ctx);
      return 0;
    case ReaderKind.KaminoVaultFeesAtLeast:
      validateKaminoVaultFees(ctx);
      return 0;
    case ReaderKind.HubBurnedAtLeast:
      validateHubBurned(ctx);
      return 0;
    // Sprint 47: kind 19 reads its Cake, fresh from the same transaction (./cake-opening.ts).
    case ReaderKind.CakeAnswer:
      cakeFresh(viewCake(ctx.metric), ctx.clock.slot, ctx.deadlineAt, ctx.target);
      return 0;
    default:
      // Kind 12 (no real byte proves its offset) and kind 16 (a balance anyone can lower): `readers/expansion.rs` refuses them.
      return refuse(ctx.kind >= 9 && ctx.kind <= 18 ? "ReaderKindNotOpen" : "UnknownReaderKind");
  }
}

/**
 * `price_touch::validate_at_creation`: the sponsored account, Full, fresh by slot then time, tight, target. The
 * closing-price kind (`price_close::validate_at_creation`, catalogue V3): the same account checks, opened only off the
 * mainnet build, and only the far bounds of the target, since nothing is read until the deadline.
 */
function validatePrice(ctx: KindContext, kind: "touch" | "close" = "touch"): number {
  if (kind === "close" && ctx.mainnetBuild) refuse("ReaderKindNotOpen");
  if (ctx.metric.address !== ctx.sponsoredAddress) refuse("MetricAccountMismatch");
  const reading = readPriceUpdate(ctx.metric.owner, ctx.metric.data, ctx.feedId);
  if (!postedWithin(reading, ctx.clock.slot, ctx.maxAge)) refuse("PriceStale");
  const refusal = checkFreshAndTight(reading, ctx.clock.unixTimestamp, ctx.maxAge, PRICE_RULES.campaignMaxConfBps);
  if (refusal === "Stale") refuse("PriceStale");
  if (refusal === "NonPositive") refuse("PriceNonPositive");
  if (refusal === "ConfidenceTooWide") refuse("PriceConfidenceTooWide");
  if (kind === "close") checkCloseTarget(reading.price, ctx.target);
  else checkPriceTarget(reading, ctx.direction, ctx.target, MIN_DISTANCE_BPS.price);
  return reading.exponent;
}

/** `spl_mint::validate_at_creation`. */
function validateSupply(ctx: KindContext): void {
  const mint = readMint(ctx.metric.owner, ctx.metric.data);
  if (mint.mintAuthorityLive) refuse("MintAuthorityLive");
  if (ctx.target < 0n) refuse("TargetUnreachable");
  if (mint.supply <= ctx.target) refuse("TargetAlreadyTouched");
  if (ctx.target > i128(mint.supply - minDistance(mint.supply, MIN_DISTANCE_BPS.supply))) refuse("TargetTooClose");
}

/** An "at least" target: not met, and at least the minimum distance above the current value. */
function validateAbove(current: bigint, target: bigint, bps: number): void {
  if (target <= current) refuse("TargetAlreadyTouched");
  if (target < i128(current + minDistance(current, bps))) refuse("TargetTooClose");
}

/** `stake_pool::validate_at_creation`: the pool, the epoch rule, a pool that still updates, the target. */
function validateStakePool(ctx: KindContext): void {
  const pool = readStakePool(ctx.metric.owner, ctx.metric.data);
  checkEpochForOpening(ctx.epoch, ctx.deadlineAt, ctx.clock, ctx.epochSchedule);
  if (pool.lastUpdateEpoch + 1n < ctx.clock.epoch) refuse("StakePoolNotUpdating");
  const current = pool.totalLamports > pool.lastEpochTotalLamports ? pool.totalLamports : pool.lastEpochTotalLamports;
  validateAbove(current, ctx.target, MIN_DISTANCE_BPS.stakePool);
}

/**
 * `vote_stake::validate_at_creation`: the vote account, the epoch rule, the target above the stake. The
 * program reads the stake by syscall; a client must pass it (RPC `getVoteAccounts`), or the check would
 * refuse less than the program does.
 */
function validateVoteStake(ctx: KindContext): void {
  readVoteAccount(ctx.metric.owner, ctx.metric.data);
  checkEpochForOpening(ctx.epoch, ctx.deadlineAt, ctx.clock, ctx.epochSchedule);
  if (ctx.voteStake === null) throw new RangeError("StakeAtLeast needs the vote account's current epoch stake");
  validateAbove(ctx.voteStake, ctx.target, MIN_DISTANCE_BPS.stake);
}

/**
 * `dbc_graduation::validate_at_creation`: the pool; its own config, priced in SOL, at least the floor; the target at
 * the threshold; a curve still open with at least 10% of the threshold missing. The program refuses a missing config
 * with `NotEnoughAccountKeys`, which has no code: the SDK's builder always passes it, so here it is the caller's error.
 */
function validateGraduation(ctx: KindContext): void {
  const pool = readCurvePool(ctx.metric.owner, ctx.metric.data);
  if (ctx.curveConfig === null) throw new RangeError("DbcGraduated needs the pool's config account");
  const threshold = openingThreshold(pool, ctx.curveConfig, ctx.dbcMinGraduationLamports);
  if (ctx.target !== threshold) refuse("TargetNotThreshold");
  if (curveGraduated(pool)) refuse("TargetAlreadyTouched");
  const missing = threshold - pool.quoteReserve;
  if (missing < minDistance(threshold, MIN_DISTANCE_BPS.dbc)) refuse("TargetTooClose");
}
