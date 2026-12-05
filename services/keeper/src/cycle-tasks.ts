/**
 * Purpose: the cycle's own tasks, moved out of cycle.ts unchanged (Sprint 53, lane qs, so cycle.ts stays under 200 lines):
 *          the resolve loop over the open campaigns (with the Clock duties' hold and the refusal hold), the pool-price
 *          windows' report, the hourly Pyth watch's report, the stage-1 contest's report and `errorText`. Each report is
 *          never a throw: a failure is its text.
 * Version: 0.1.0
 * Sprint:  06 (server and primary keeper); 14; 15; 43; 46; RPC audit, 2026-11-18; 53 (the split)
 */
import { Status } from "@brot/sdk/read";

import type { ChainView } from "./chain";
import { contestTask } from "./contest";
import type { CycleContext, CycleReport } from "./cycle";
import { onLane } from "./day-wire";
import type { LandingContext } from "./landing";
import { log } from "./log";
import { poolTask } from "./pool-window";
import { worthSimulating } from "./prefilter";
import { holdable, holdState } from "./refusal-hold";
import { tryResolve, type Attempt, type AttemptResult } from "./resolve";

const ACTIONS: readonly Attempt[] = ["resolved", "wouldResolve", "refused", "failed"];

/** The resolve loop; `clockHeld` are the campaigns the Clock duties hold, left to them; `held` counts the refusal hold's. */
export async function resolveOpen(
  ctx: CycleContext,
  landing: LandingContext,
  view: ChainView,
  clockHeld: ReadonlySet<string>,
  now: number,
) {
  const hold = ctx.refusals ?? null;
  const counts: Record<Attempt, number> = { resolved: 0, wouldResolve: 0, notYet: 0, refused: 0, failed: 0 };
  const attempts: AttemptResult[] = [];
  let skipped = 0;
  let held = 0;
  const opens = view.campaigns.filter((item) => item.campaign.status === Status.Open);
  hold?.keepOnly(new Set(opens.map((open) => String(open.address))));
  for (const open of opens) {
    const metric = view.metrics.get(open.campaign.metricAccount) ?? null;
    const verdict = worthSimulating(open.campaign, metric, view.chain, ctx.build ?? "devnet");
    if (verdict.feedWaitEnded) ctx.settle.alerter?.alert("feed_wait_ended", open.address, { why: verdict.why });
    if (!verdict.simulate || clockHeld.has(open.address)) {
      skipped++;
      continue;
    }
    const state = hold ? holdState(open.campaign, metric, view.chain) : null;
    if (hold && !hold.ready(open.address, state, now)) {
      held++;
      continue;
    }
    let result: AttemptResult;
    try {
      result = await tryResolve(landing, open, "W");
    } catch (error) {
      result = { attempt: "failed", campaign: open.address, detail: errorText(error) };
    }
    counts[result.attempt]++;
    attempts.push(result);
    if (ACTIONS.includes(result.attempt)) log(result.attempt, { campaign: result.campaign, detail: result.detail });
    const reason = result.attempt === "refused" ? result.detail : null;
    hold?.record(open.address, state, reason, holdable(reason, open.campaign, metric, view.chain), now);
  }
  return { counts, attempts, skipped, held };
}

/** Sprint 43: the windows' lead is the gap cap's ceiling, 600 s, so the heartbeat and the first track precede it. */
const POOL_LEAD = 600n;
const POOL_TRACK_EVERY = 600n;

export async function poolReport(ctx: CycleContext, landing: LandingContext, view: ChainView): Promise<CycleReport["pool"]> {
  if (!ctx.pool) return null;
  try {
    const results = await poolTask(onLane(landing, "W"), view.campaigns, view.chain.unixTimestamp, ctx.pool, {
      lead: POOL_LEAD,
      trackEverySecs: POOL_TRACK_EVERY,
    });
    for (const r of results.filter((x) => x.outcome === "failed" || x.outcome === "refused")) log("pool", r);
    return {
      landed: results.filter((r) => r.outcome === "landed" || r.outcome === "wouldSend").length,
      failed: results.filter((r) => r.outcome === "failed" || r.outcome === "refused").length,
    };
  } catch (error) {
    return { error: errorText(error) };
  }
}

export async function pythReport(ctx: CycleContext, landing: LandingContext): Promise<CycleReport["pyth"]> {
  if (!ctx.pyth) return null;
  try {
    return await ctx.pyth.check(landing.rpc);
  } catch (error) {
    return { error: errorText(error) };
  }
}

export async function contestReport(ctx: CycleContext, landing: LandingContext, view: ChainView) {
  if (!ctx.contest) return null;
  try {
    return await contestTask(ctx.contest, onLane(landing, "W"), view, ctx.settle.enabled);
  } catch (error) {
    return { error: errorText(error) };
  }
}

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
