/**
 * Purpose: the join lock (`outcome_knowable`) of the pool and curve counters, Sprint 53's kinds 11, 13 and 14 (and Sprint 54's 12, 15, 17 and 18): a counter at or
 *          past the target (kinds 11 and 13, which only grow: nothing later undoes it), a curve completed or its launch window
 *          over (kind 14: a later completion is a NO). Mirrors programs/brot-markets/src/readers/{counter_at_least,
 *          damm_v2_fees,clmm_fees,dbc_within}.rs; ./knowable.ts calls it.
 * Version: 0.1.1 (Sprint 54's fix round: the header names kind 12; 0.1.0)
 * Sprint:  54 (lane qw)
 *
 * An unreadable metric account is a refusal with the reader's error, as at the join. Kinds 11 and 13 read the same value as
 * resolution (not the opening's `AnswerImpossibleAtBirth` check), kind 14 the pool and its launch alone (no config).
 */
import type { Campaign } from "./accounts";
import { curveGraduated, readCurvePool } from "./chain/dbc";
import { launchOf, windowEnd } from "./chain/dbc-window";
import { hubBurnedTotal, kaminoPerformanceFees, pepperCompleted, readPepperCurve } from "./chain/house-readers";
import { ammLockedLp, clmmSolFees, dammSolProtocolFees } from "./chain/pool-counters";
import type { FetchedAccount } from "./quote";
import type { ChainTime } from "./rpc";

/** Kind 11: the pool's protocol fees on its wrapped-SOL side have reached the target. */
export const dammFeesLocked = (campaign: Pick<Campaign, "target">, metric: FetchedAccount): boolean =>
  dammSolProtocolFees(metric.owner, metric.data) >= campaign.target;

/** Kind 13: the pool's fee total on its wrapped-SOL side has reached the target. */
export const clmmFeesLocked = (campaign: Pick<Campaign, "target">, metric: FetchedAccount): boolean =>
  clmmSolFees(metric.owner, metric.data) >= campaign.target;

/** Kind 14: the curve completed, or the window (`campaign.target` seconds from the launch) is over. */
export function dbcWithinLocked(
  campaign: Pick<Campaign, "target">,
  metric: FetchedAccount,
  chain: Pick<ChainTime, "unixTimestamp">,
): boolean {
  const pool = readCurvePool(metric.owner, metric.data);
  const end = windowEnd(launchOf(metric.data), campaign.target);
  return curveGraduated(pool) || chain.unixTimestamp > end;
}

/** Kind 15: the pepper curve is full or graduated (`completed`: once full, nothing the crowd does moves the answer). */
export const pepperLocked = (metric: FetchedAccount): boolean =>
  pepperCompleted(readPepperCurve(metric.owner, metric.data));

/** Kind 17: the vault's performance fees have reached the target (not the opening's "charges a fee" check). */
export const kaminoVaultFeesLocked = (campaign: Pick<Campaign, "target">, metric: FetchedAccount): boolean =>
  kaminoPerformanceFees(metric.owner, metric.data) >= campaign.target;

/** Kind 18: the hub's burned total has reached the target. */
export const hubBurnedLocked = (campaign: Pick<Campaign, "target">, metric: FetchedAccount): boolean =>
  hubBurnedTotal(metric.owner, metric.data) >= campaign.target;

/** Kind 12: the older AMM pool's locked LP has reached the target. */
export const ammLockedLocked = (campaign: Pick<Campaign, "target">, metric: FetchedAccount): boolean =>
  ammLockedLp(metric.owner, metric.data) >= campaign.target;
