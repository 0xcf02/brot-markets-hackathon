/**
 * Purpose: kind 9's join lock (`ClockAtLeast`, QUESTION-FORMATS-SPEC 1.0.2 section 3.4's table: "joins refused at or
 *          past any Clock target the question uses, by the Clock alone"): the stored target, the Clock at or past it,
 *          or the answer decided by the program's two paces from now to the deadline (red team F5). Mirrors
 *          programs/brot-markets/src/readers/clock_at_least.rs `stored_target` and `outcome_knowable`; ./knowable.ts
 *          calls it, and kind 10's lock (the measured epoch started) is written there.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * Nothing is read but the Clock and, for an epoch target, the schedule the program reads by `sol_get_sysvar`: the
 * EpochSchedule sysvar, whose account is the campaign's metric account for an epoch target.
 */
import type { Campaign } from "./accounts";
import { decidedByPace, slotsToGo, sysvarAt, type ClockNow, type ClockTarget } from "./chain/clock";
import { epochScheduleFromBytes, type EpochSchedule } from "./chain/epoch";
import { refuse } from "./errors";
import { U64_MAX } from "./math/integers";
import type { FetchedAccount } from "./quote";

/** `stored_target`: the metric account's sysvar and the target, a u64; `BadAccountData` otherwise. */
export function storedClockTarget(campaign: Pick<Campaign, "target" | "metricAccount">): ClockTarget {
  if (campaign.target < 0n || campaign.target > U64_MAX) refuse("BadAccountData");
  const on = sysvarAt(campaign.metricAccount);
  if (on === null) return refuse("BadAccountData");
  return { on, n: campaign.target };
}

/** `outcome_knowable` for kind 9. */
export function clockLocked(
  campaign: Pick<Campaign, "target" | "metricAccount" | "deadlineAt">,
  metric: FetchedAccount,
  chain: ClockNow,
  epochSchedule?: EpochSchedule,
): boolean {
  const target = storedClockTarget(campaign);
  if ((target.on === "Clock" ? chain.slot : chain.epoch) >= target.n) return true;
  const schedule = target.on === "Clock" ? null : (epochSchedule ?? epochScheduleFromBytes(metric.data));
  const toGo = slotsToGo(target, chain, schedule as EpochSchedule);
  return decidedByPace(chain.unixTimestamp, toGo, campaign.deadlineAt);
}
