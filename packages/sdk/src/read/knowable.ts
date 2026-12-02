/**
 * Purpose: the join lock (BR-06) as the program applies it, for a client that wants to know whether a
 *          join can still go in: `outcomeKnowable` per kind (the price band reaching the target on the
 *          sponsored account, the supply at the target, the locked liquidity at the target, the measured
 *          epoch started, a DBC curve completed) and the proximity buffer of a price campaign. Mirrors
 *          programs/brot-markets/src/readers/*.rs `outcome_knowable` and instructions/entries/join_rules.rs.
 * Version: 0.1.6 (Sprint 54: kinds 15, 17 and 18, ./knowable-pools.ts; 0.1.5, kinds 11, 13 and 14, ./knowable-pools.ts; 0.1.4, Sprint 47: kind 19, its Cake's lock, ./cake.ts; 0.1.3, Sprint 46: kinds 9 and 10,
 *          ./knowable-questions.ts; 0.1.2, Sprint 44: kind 6, retired, and kinds 11 to 19, not built, refused as the
 *          program refuses them; 0.1.1: the sixth kind's lock)
 * Sprint:  05 (SDK); 44; 46; 47; 54
 *
 * An unreadable metric account is a refusal with the reader's error, as at the join. Kind 9's epoch target counts on
 * the cluster's schedule: `epochSchedule` is the EpochSchedule sysvar the program reads, and left out it is read from
 * the metric account, which for an epoch target is that sysvar itself.
 */
import type { EpochSchedule } from "./chain/epoch";
import { readCpmmPool, swapsEnabled } from "./chain/pool-price";
import { cakeLocked, viewCake } from "./cake";
import { clockLocked } from "./knowable-questions";
import {
  ammLockedLocked,
  clmmFeesLocked,
  dammFeesLocked,
  dbcWithinLocked,
  hubBurnedLocked,
  kaminoVaultFeesLocked,
  pepperLocked,
} from "./knowable-pools";
import { refuse } from "./errors";
import { Direction, PRICE_RULES, ReaderKind } from "./constants";
import type { Campaign } from "./accounts";
import { bytesToHex } from "./bytes";
import { readLockedLiquidity, readMint } from "./chain/accounts";
import { curveGraduated, readCurvePool } from "./chain/dbc";
import { bandReachesTarget, minDistance, postedWithin, publishedWithin } from "./chain/price-rules";
import { readPriceUpdate, type PriceReading } from "./chain/price-update";
import { i128 } from "./math/integers";
import type { FetchedAccount } from "./quote";
import type { ChainTime } from "./rpc";

/** The campaign's price, read as the join reads it: Full, its feed, the stored exponent, fresh by time and slot. */
export function joinPriceReading(campaign: Campaign, metric: FetchedAccount, chain: ChainTime): PriceReading {
  const reading = readPriceUpdate(metric.owner, metric.data, bytesToHex(campaign.feedId));
  if (reading.exponent !== campaign.priceExponent) refuse("PriceExponentChanged");
  const fresh =
    publishedWithin(reading, chain.unixTimestamp, campaign.maxAge) &&
    postedWithin(reading, chain.slot, campaign.maxAge);
  if (!fresh) refuse("JoinPriceStale");
  return reading;
}

/**
 * True once the campaign's outcome can no longer change, or is already decided: the join refuses then
 * (`OutcomeKnowable`). The epoch kinds read nothing: the measured epoch has started or not.
 */
export function outcomeKnowable(
  campaign: Campaign,
  metric: FetchedAccount,
  chain: ChainTime,
  epochSchedule?: EpochSchedule,
): boolean {
  switch (campaign.kind) {
    case ReaderKind.PriceTouch:
      return bandReachesTarget(joinPriceReading(campaign, metric, chain), campaign.direction, campaign.target);
    case ReaderKind.SupplyAtMost:
      return readMint(metric.owner, metric.data).supply <= campaign.target;
    case ReaderKind.DammV2LockedAtLeast:
      return readLockedLiquidity(metric.owner, metric.data) >= campaign.target;
    case ReaderKind.StakePoolTvlAtLeast:
    case ReaderKind.StakeAtLeast:
      return chain.epoch >= campaign.epoch;
    case ReaderKind.DbcGraduated:
      return curveGraduated(readCurvePool(metric.owner, metric.data));
    // Sprint 43: entries already close at the window's start; the lock also closes them while swaps are disabled.
    case ReaderKind.PoolPriceAverage:
      return !swapsEnabled(readCpmmPool(metric.owner, metric.data));
    // Catalogue V3: the price that decides is published after the deadline, and entries close before it.
    case ReaderKind.PriceAtClose:
      return false;
    // Sprint 46: the Clock at or past the target, or the answer decided by the paces; the stake share at E's start.
    case ReaderKind.ClockAtLeast:
      return clockLocked(campaign, metric, chain, epochSchedule);
    case ReaderKind.StakeShareAtLeast:
      return chain.epoch >= campaign.epoch;
    // Sprint 47: kind 19 reads its Cake (cake_answer.rs `outcome_knowable`): no longer open, or a pool's epoch lock.
    case ReaderKind.CakeAnswer:
      return cakeLocked(viewCake(metric), chain.epoch);
    // Sprint 54: the pool and curve counters (./knowable-pools.ts): the counter at the target, the curve completed or its window over.
    case ReaderKind.DammV2FeesAtLeast:
      return dammFeesLocked(campaign, metric);
    case ReaderKind.AmmLockedLpAtLeast:
      return ammLockedLocked(campaign, metric);
    case ReaderKind.ClmmFeesAtLeast:
      return clmmFeesLocked(campaign, metric);
    case ReaderKind.DbcGraduatedWithin:
      return dbcWithinLocked(campaign, metric, chain);
    // Sprint 54: the house-demonstration readers (readers/{pepper_graduated,kamino_vault_fees,hub_burned}.rs): the curve full or
    // graduated, a counter at the target. Kind 16 (a balance anyone can lower) stays closed.
    case ReaderKind.PepperGraduated:
      return pepperLocked(metric);
    case ReaderKind.KaminoVaultFeesAtLeast:
      return kaminoVaultFeesLocked(campaign, metric);
    case ReaderKind.HubBurnedAtLeast:
      return hubBurnedLocked(campaign, metric);
    // Sprint 44: kind 6 is retired (spec section 7.10); kind 16 (a balance) has no reader: the program's
    // join lock refuses them (`readers/mod.rs`, `readers/expansion.rs`), so every join of them is refused the same way.
    case ReaderKind.CheckinMirror:
      return refuse("ReaderKindNotOpen");
    default:
      return refuse(campaign.kind >= 9 && campaign.kind <= 18 ? "ReaderKindNotOpen" : "BadAccountData");
  }
}

/**
 * The proximity buffer (question 7): a price join is refused while the band's edge on the target's
 * side is less than 1% of the price from the target (`buffer_refuses`).
 */
export function joinBufferRefuses(campaign: Campaign, reading: PriceReading): boolean {
  const margin = minDistance(reading.price, PRICE_RULES.joinBufferBps);
  const gap =
    campaign.direction === Direction.Above
      ? i128(campaign.target - i128(reading.price + reading.conf))
      : i128(i128(reading.price - reading.conf) - campaign.target);
  return gap < margin;
}
