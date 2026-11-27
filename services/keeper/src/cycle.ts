/**
 * Purpose: one keeper cycle: read the chain in batches (chain.ts); simulate `resolve_campaign` for each open campaign
 *          worth it (prefilter.ts) and send what the program accepts; re-read the contests at stage 1 when RPC B is
 *          configured (contest.ts); run the settlement task (settle.ts, behind its switch: it also finalizes a lapsed
 *          contest and settles the sealed fees); watch Pyth's programs; let the chain watch raise its alerts; and
 *          report, for /healthz, the counts,
 *          the pending work, `open_campaigns` against `max_open_campaigns`, the SOL in the vaults and the keeper's
 *          balance. A failure on one campaign is logged and does not stop the others. The backoff, the daily claim
 *          clock and the watches' memory live in the context main.ts builds; the chain is re-read every cycle. Since
 *          the RPC audit (2026-11-18) the context keeps the campaign directory (directory.ts), so an idle cycle reads
 *          one batch; without one, every cycle lists the campaigns, as before. Since round 2 (2026-11-20) it also
 *          keeps the refusal hold (refusal-hold.ts): a price campaign's stable proof refusal is not simulated again
 *          until something it depends on changes or its wait ends. Since round 3 (2026-11-23) the report says how
 *          soon the next cycle must run (pace.ts).
 *          Since Sprint 46 (lane qs): the prefilter reads the keeper's build (kinds 9 and 10, P-1c's wait), and the
 *          Clock duties plan first, right after the chain read and before the resolve loop (clock-duty.ts); the loop
 *          leaves the campaigns they hold alone, and reports P-1c's wait reaching its bound (`feed_wait_ended`).
 *          Since Sprint 47 (lane qs): last, the cycle kicks kind 19's Cake duties in their own loop (cake-runner.ts) and
 *          reports the last finished run; they never hold the cycle (its fix round, diff audit H1).
 *          Since Sprint 50 the view holds the pots (pot-chain.ts) and the same loop runs their duties (pot-duty.ts).
 * Version: 0.8.0 (merge of `main`: round 3's pace, round 2's hold and the RPC audit's directory, on Sprint 50's fix
 *          round; 0.7.1, the pots read after the Clock duties' plan; 0.7.0, Sprint 50: the pots; 0.6.1, Sprint 47's
 *          fix round: the Cake duties kicked off the cycle; 0.6.0, Sprint 47: the Cake duties; 0.5.1, the fix round:
 *          the duties planned first, red team M1; 0.5.0, Sprint 46: the build and the Clock duties; 0.4.0, Sprint 43:
 *          the pool-price windows; 0.3.0, Sprints 14 and 15)
 * Sprint:  06 (server and primary keeper); 07 carry-over; 14 and 15 (lane L14K); 43; 46; 47; 50; RPC audit, 2026-11-18
 */
import { Status, type Cluster } from "@brot/sdk/read";

import type { CakeRunReport, CakeRunner } from "./cake-runner";
import type { ChainWatch } from "./chain-watch";
import type { ClockDuties } from "./clock-duty";
import { contestTask, type ContestDeps, type ContestReport } from "./contest";
import { readChainView, type ChainView } from "./chain";
import type { Directory } from "./directory";
import type { LandingContext } from "./landing";
import { log } from "./log";
import { worthSimulating } from "./prefilter";
import { poolTask, type PoolMemory } from "./pool-window";
import { readPots, type PotScan } from "./pot-chain";
import { potsReadDue } from "./pot-pace";
import type { PythReport, PythWatch } from "./pyth-watch";
import { paceOf, type Pace } from "./pace";
import { holdable, holdState, type RefusalHold } from "./refusal-hold";
import { tryResolve, type Attempt, type AttemptResult } from "./resolve";
import { settleTask, type SettleContext, type SettleReport } from "./settle";
import { exposureOf, openCampaignsUsage } from "./watch-rules";

export type CycleContext = {
  landing: Omit<LandingContext, "dryRun">;
  settle: Omit<SettleContext, "landing">;
  watch: ChainWatch | null;
  pyth: PythWatch | null;
  /** The stage-1 re-read, only with RPC B configured (the standby's independent read); absent: none. */
  contest?: ContestDeps | null;
  /** Sprint 43: the pool-price windows' memory (the last track of each); absent: the pool task is off. */
  pool?: PoolMemory | null;
  /** Sprint 46: the program build the keeper reads (event-watch.ts's `keeperBuild`); devnet's when absent. */
  build?: Cluster;
  /** Sprint 46: the Clock duties of kinds 9 and 10; absent: only the cycle resolves them, up to a cycle late. */
  clock?: ClockDuties | null;
  /** Sprint 47: kind 19's Cake duties (records, pools, resolution) and their hourly scan, in their own loop. */
  cake?: CakeRunner | null;
  /** Sprint 50: the pots' discovery (pot-chain.ts); absent: no pot is read (KEEPER_POTS=off). */
  pots?: PotScan | null;
  /** RPC audit: the campaigns kept between cycles; absent: every cycle lists them. */
  directory?: Directory | null;
  /** Round 2: stable proof refusals held back; absent: every refused campaign is simulated each cycle. */
  refusals?: RefusalHold | null;
  /** Round 3's review: the head batch is read at this slot or later (the pusher's signal, wake-slot.ts). */
  minContextSlot?: bigint | null;
};

export type CycleReport = {
  at: string;
  durationMs: number;
  dryRun: boolean;
  /** Campaigns with status Open (the resolve task's). */
  openCampaigns: number;
  counts: Record<Attempt, number>;
  /** Open campaigns not simulated: the batched read showed nothing to resolve yet. */
  skipped: number;
  /** Round 2: open campaigns not simulated because a stable refusal waits (refusal-hold.ts). */
  held: number;
  keeperLamports: string;
  campaigns: Record<string, number>;
  /** The program's own count of paid openings against its ceiling (the 80% alert's numbers). */
  maxOpenCampaigns: ReturnType<typeof openCampaignsUsage>;
  /** The SOL held in every campaign's vault, in lamports. */
  exposureLamports: string;
  settle: SettleReport;
  contest: ContestReport | { error: string } | null;
  pyth: PythReport | { error: string } | null;
  /** Sprint 43: the windows tracked and closed this cycle. */
  pool: { landed: number; failed: number } | { error: string } | null;
  /** Sprint 47: the Cake duties' last finished run (they run in their own loop, cake-runner.ts). */
  cake?: CakeRunReport | null;
  readBatches: number;
  /** RPC audit: the campaigns were listed this cycle (`getProgramAccounts`), not read from the head batch. */
  listed: boolean;
  alerts: number;
  /** Round 3: how soon the next cycle must run (pace.ts); followed only with KEEPER_PACE=on. */
  pace: Pace;
};

const ACTIONS: readonly Attempt[] = ["resolved", "wouldResolve", "refused", "failed"];

/** The resolve loop; `clockHeld` are the campaigns the Clock duties hold, left to them; `held` counts the refusal hold's. */
async function resolveOpen(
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
      result = await tryResolve(landing, open);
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

async function poolReport(ctx: CycleContext, landing: LandingContext, view: ChainView): Promise<CycleReport["pool"]> {
  if (!ctx.pool) return null;
  try {
    const results = await poolTask(landing, view.campaigns, view.chain.unixTimestamp, ctx.pool, {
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

async function pythReport(ctx: CycleContext, landing: LandingContext): Promise<CycleReport["pyth"]> {
  if (!ctx.pyth) return null;
  try {
    return await ctx.pyth.check(landing.rpc);
  } catch (error) {
    return { error: errorText(error) };
  }
}

export async function runCycle(ctx: CycleContext, dryRun: boolean): Promise<CycleReport> {
  const started = Date.now();
  const landing: LandingContext = { ...ctx.landing, dryRun };
  const view = await readChainView(landing.rpc, landing.payer.address, ctx.directory ?? undefined, ctx.minContextSlot);
  if (ctx.clock) {
    // The duties plan first: a long resolve loop, or the pots' read after, never delays an armed moment (red team M1).
    const open = view.campaigns.filter((item) => item.campaign.status === Status.Open);
    await ctx.clock.plan(open, view.chain, view.chainReadAt ?? started).catch((error: unknown) => {
      log("clock-duty-error", { detail: errorText(error) });
    });
  }
  if (ctx.pots) {
    // Sprint 52's fix round (red team H2): while every known pot is waiting for a moment of its own (pot-pace.ts), the cycle keeps
    // the list it read at most 10 minutes ago and reads no pot: a pot waiting 7 days for its deadline costs 144 reads a day, not 5,760.
    const [scan, nowMs] = [ctx.pots, Date.now()];
    const discoverAtMs = scan.nextAt;
    if (potsReadDue(scan.quiet ?? null, { nowMs, discoverAtMs, chain: view.chain })) {
      await readPots(landing.rpc, scan, view.config, nowMs, { log, alerter: ctx.settle.alerter })
        .then((pots) => {
          view.pots = pots;
          scan.quiet = { pots, atMs: nowMs };
        })
        .catch((error: unknown) => log("pot-read", { detail: errorText(error) }));
    } else view.pots = scan.quiet!.pots;
  }
  const clockHeld = new Set(ctx.clock?.armed() ?? []);
  const { counts, attempts, skipped, held } = await resolveOpen(ctx, landing, view, clockHeld, started);
  const contest = await contestReport(ctx, landing, view);
  const settle = await settleTask({ ...ctx.settle, landing }, view);
  const pyth = await pythReport(ctx, landing);
  const pool = await poolReport(ctx, landing, view);
  ctx.cake?.kick(view, landing);
  const cake = ctx.cake?.last() ?? null;
  const alerts = ctx.watch ? ctx.watch.observe(view, attempts, ctx.settle.enabled).length : 0;
  const byStatus: Record<string, number> = { Open: 0, InReview: 0, Contested: 0, Settling: 0, Settled: 0 };
  for (const { campaign } of view.campaigns)
    byStatus[Status[campaign.status]] = (byStatus[Status[campaign.status]] ?? 0) + 1;
  return {
    at: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    dryRun,
    openCampaigns: byStatus.Open ?? 0,
    counts,
    skipped,
    held,
    keeperLamports: view.keeperLamports.toString(),
    campaigns: byStatus,
    maxOpenCampaigns: openCampaignsUsage(view.config),
    exposureLamports: exposureOf(view.vaults).toString(),
    settle,
    contest,
    pyth,
    pool,
    cake,
    readBatches: view.batches,
    listed: view.listed ?? true,
    alerts,
    pace: paceOf(view, { counts, settle, contest, pool }),
  };
}

async function contestReport(ctx: CycleContext, landing: LandingContext, view: ChainView) {
  if (!ctx.contest) return null;
  try {
    return await contestTask(ctx.contest, landing, view, ctx.settle.enabled);
  } catch (error) {
    return { error: errorText(error) };
  }
}

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));
