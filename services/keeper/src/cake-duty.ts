/**
 * Purpose: one run of the keeper's duties for the open kind 19 campaigns (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 4.1
 *          and 6.2 to 6.3), from the Cakes the last cycle's batched read holds (no read of its own). Since the fix round
 *          [ORCH 2026-11-24] it runs off the cycle (cake-runner.ts), within a time budget: no new Cake or moment starts
 *          once it is spent. Per Cake, in its own try (one Cake's error never skips another, with its own back-off):
 *          the backstop alert; once the program would decide the Cake, `cake_resolve` then `resolve_campaign` in one
 *          transaction; its due price records gathered by moment for every Cake at once (cake-moments.ts); its pools
 *          (cake-pool-duty.ts). With `backstopOnly` (KEEPER_CAKE=off) only a Cake past its 30-day backstop is resolved.
 *          Since Sprint 50 the open pots' Cakes are in the same run (`openCakes`), a pot's resolution being `cake_resolve`.
 *          Since Sprint 51 a pot's Cake that is a race is also scanned for its touches (race-duty.ts); one that is F9 on the
 *          Clock has its crossing recorded by crossing-duty.ts, planned by the runner (cake-runner.ts), which times it.
 * Version: 0.4.0 (Sprint 51: touches; 0.3.0, Sprint 50: the pots' Cakes; 0.2.0, the fix round: the time budget, a try per Cake, the moments, the
 *          backstop-only mode, dry runs as tries, the spent resolution's alert; 0.1.0, the first pass)
 * Sprint:  47 (lane qs: the Cake and kind 19); 50
 */
import { address, type Address } from "@solana/kit";
import { CakeState, QUESTION_CONSTANTS, Status, decodeCake, type Cake } from "@brot/sdk/read";

import type { AlertKind, Alerter } from "./alert";
import { cakeResolutionIxs, potResolutionIxs } from "./cake-ix";
import { clockTasks } from "./cake-clock-duty";
import { stampTasks } from "./cake-stamp-duty";
import { closedRace, racePass } from "./race-pass";
import { bookOpen, isRace } from "./race-rules";
import { landSteps } from "./cake-land";
import type { CakeMemory } from "./cake-memory";
import { gather, recordMoments, type Moment } from "./cake-moments";
import { poolTasks } from "./cake-pool-duty";
import type { postProofs, PriceDeps } from "./cake-price";
import {
  CAKE_KIND,
  cakeDecidable,
  isClockSource,
  isPoolSource,
  isPriceSource,
  missingRecords,
  type Missing,
} from "./cake-rules";
import type { ChainView } from "./chain";
import { firstSlotOf, SLOTS_PER_EPOCH } from "./clock-rules";
import type { LandingContext } from "./landing";
import type { Crossings } from "./crossing-duty";
import type { PotDutyDeps } from "./pot-duty";

/** Seconds after a price moment before Pyth's service is asked for its first update [PROP]. */
export const SETTLE_SECS = 5n;
/** A pool record still missing with less than this share of its epoch left is alerted [PROP: a tenth]. */
export const POOL_WARN_SLOTS = SLOTS_PER_EPOCH / 10n;
/** A day before the 30-day backstop. */
export const BACKSTOP_WARN_SECS = 86_400n;
/** One run's time budget: no new Cake or moment starts after it [PROP: 40 s]. */
export const RUN_BUDGET_MS = 40_000;

export type CakeDutyDeps = {
  memory: CakeMemory;
  alerter: Pick<Alerter, "alert"> | null;
  /** The price records' dependencies but the landing (the run's, with its dry run); `null` without a service key. */
  price: Omit<PriceDeps, "landing"> | null;
  log: (event: string, fields: Record<string, unknown>) => void;
  nowMs?: () => number;
  /** The proofs' posting (cake-price.ts's `postProofs`); a test without Pyth's programs injects its own. */
  postProofs?: typeof postProofs;
  budgetMs?: number;
  /** KEEPER_CAKE=off: only a Cake past its 30-day backstop is resolved, so it never waits on another wallet. */
  backstopOnly?: boolean;
  /** The feeds (hex) the devnet build records (`feeds/index.rs`'s `RECORDABLE`); `null` names none refused. */
  recordable?: ReadonlySet<string> | null;
  /** Sprint 50: the pots' duties after the Cakes' (pot-duty.ts), sent only with KEEPER_SETTLE on; absent: none. */
  pot?: PotDutyDeps | null;
  /** Sprint 51: F9's Clock crossings (crossing-duty.ts), planned by the runner after the duties; absent: none. */
  crossings?: Crossings | null;
};

export type CakeReport = { cakes: number; recorded: number; resolved: number; poolsUpdated: number; failed: number };

/** One open Cake's run: what its tasks share. */
export type CakeTask = {
  deps: CakeDutyDeps;
  landing: LandingContext;
  view: ChainView;
  campaign: Address;
  cakeAt: Address;
  cake: Cake;
  missing: Missing[];
  /** A pot's review window (seconds), to say when its review ends in a race's alerts (race-alerts.ts). */
  reviewSecs?: number;
  nowMs: number;
  report: CakeReport;
  alert: (kind: AlertKind, key: string, detail: Record<string, string | number>) => void;
};

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The open kind 19 campaigns of `view` with their decoded Cakes (a Cake the loader refuses is logged and skipped), and,
 * since Sprint 50, the open pots' Cakes (`pot`, its owner the pot's address): a pot's Cake is recorded and resolved by
 * the same duties, its resolution being `cake_resolve` alone, which puts the pot in review.
 */
export function openCakes(view: ChainView, log: CakeDutyDeps["log"]) {
  const out: { campaign: Address; cake: Cake; cakeAt: Address; pot: boolean; reviewSecs?: number }[] = [];
  // The pots' Cakes go after kind 19's, so a crowd of pots never takes the shared budget from a kind 19 Cake.
  for (const { address: at, campaign } of view.campaigns) {
    if (campaign.kind !== CAKE_KIND || campaign.status !== Status.Open) continue;
    const held = view.metrics.get(campaign.metricAccount);
    if (!held) continue;
    try {
      out.push({ campaign: at, cake: decodeCake(held), cakeAt: address(campaign.metricAccount), pot: false });
    } catch (error) {
      log("cake-unreadable", { campaign: at, detail: text(error) });
    }
  }
  for (const at of view.pots ?? [])
    if (at.pot.status === Status.Open && at.cake !== null)
      out.push({ campaign: at.address, cake: at.cake, cakeAt: at.cakeAt, pot: true, reviewSecs: at.pot.reviewWindowSecs });
  return out;
}

/** `races`: the runner's list for the races' pass, which it runs itself after F9's plan; absent, this run does it. */
export async function cakeDuties(
  deps: CakeDutyDeps,
  landing: LandingContext,
  view: ChainView,
  races?: CakeTask[],
): Promise<CakeReport> {
  const report: CakeReport = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
  const clock = deps.nowMs ?? Date.now;
  const nowMs = clock();
  const inBudget = () => clock() - nowMs < (deps.budgetMs ?? RUN_BUDGET_MS);
  const { unixTimestamp: now, epoch } = view.chain;
  const alert: CakeTask["alert"] = (kind, key, detail) => {
    if (deps.memory.firstAlert(`${kind}:${key}`)) deps.alerter?.alert(kind, key, detail);
  };
  const moments = new Map<bigint, Moment>();
  const cakes = openCakes(view, deps.log);
  const [open, raceTasks] = [new Set<string>(cakes.map((c) => c.cakeAt)), races ?? []];
  for (const { campaign, cake, cakeAt, pot, reviewSecs } of cakes) {
    if (cake.state !== CakeState.Open) continue; // the cycle's prefilter resolves the campaign itself
    if (!inBudget()) break;
    const key = `cake:${cakeAt}`;
    const task: CakeTask = { deps, landing, view, campaign, cakeAt, cake, missing: [], nowMs, report, alert };
    if (reviewSecs !== undefined) task.reviewSecs = reviewSecs;
    const race = pot && isRace(cake);
    if (!deps.memory.mayTry(key, nowMs)) continue;
    report.cakes++;
    try {
      const limit = cake.content.deadlineAt + BigInt(QUESTION_CONSTANTS.CAKE_RESOLVE_LIMIT_SECS);
      if (now > limit - BACKSTOP_WARN_SECS)
        alert("cake_backstop_near", cakeAt, { campaign, backstopAt: Number(limit) });
      if (deps.backstopOnly ? now > limit : cakeDecidable(cake, now, epoch, pot, view.chain.slot)) {
        if (race) closedRace(task); // a book closed on an unread span is alerted before the resolution (red team H3)
        await resolve(deps, landing, { campaign, cakeAt, pot }, { nowMs, report, alert });
        continue;
      }
      if (deps.backstopOnly) continue;
      task.missing = missingRecords(cake, now, epoch, pot);
      const missing = task.missing;
      warnPools(task);
      const due = missing.filter((m) => isPriceSource(m.source) && m.window === "due" && now >= m.at! + SETTLE_SECS);
      if (due.length > 0 && !deps.price)
        alert("cake_feed_unfetchable", `${cakeAt}:${due[0]!.at}`, { campaign, why: "no Pyth service key" });
      else gather(moments, task, due, deps.recordable ?? null);
      report.recorded += (await poolTasks(task)) + (await clockTasks(task)) + (await stampTasks(task));
      if (race) raceTasks.push(task); // Sprint 51: its touches run in the races' pass, after the other duties
      deps.memory.done(key);
    } catch (error) {
      report.failed++;
      deps.log("cake-error", { campaign, tries: deps.memory.tries(key) + 1, detail: text(error) });
      // A race with its book open is never backed off past a cycle: its minutes are what the Cake is waiting for.
      if (race && bookOpen(cake, now)) deps.memory.done(key);
      else deps.memory.failed(key, nowMs);
    }
  }
  if (deps.price && moments.size > 0)
    report.recorded += await recordMoments({ deps, landing, nowMs, report, alert, now, inBudget }, moments);
  if (!races) await racePass(deps, raceTasks, view.pots ? open : null, report);
  return report;
}

/** `cake_resolve` and `resolve_campaign` in one transaction; a dry run counts as a try; spent, a long retry. */
async function resolve(
  deps: CakeDutyDeps,
  landing: LandingContext,
  of: { campaign: Address; cakeAt: Address; pot: boolean },
  run: { nowMs: number; report: CakeReport; alert: CakeTask["alert"] },
) {
  const { campaign, cakeAt, pot } = of;
  const { nowMs, report, alert } = run;
  const key = `resolve:${cakeAt}`;
  if (!deps.memory.mayTry(key, nowMs)) return;
  const ixs = pot ? await potResolutionIxs(cakeAt, campaign) : await cakeResolutionIxs(cakeAt, campaign);
  const landed = await landSteps(landing, "cakeResolve", key, [ixs]);
  if (landed.ok === true) {
    report.resolved++;
    deps.memory.done(key);
    return;
  }
  report.failed++;
  if (deps.memory.failed(key, nowMs))
    alert("cake_backstop_near", `${cakeAt}:spent`, { campaign, why: "the resolution's tries are spent" });
  const detail = landed.ok === "wouldSend" ? "a dry run" : landed.detail;
  deps.log("cake-resolve", { campaign, tries: deps.memory.tries(key), detail });
}

/** A due pool or Clock record (a pot's F5) still missing in its epoch's last tenth. */
function warnPools(t: CakeTask) {
  const { epoch, slot } = t.view.chain;
  if (firstSlotOf(epoch + 1n) - slot >= POOL_WARN_SLOTS) return;
  for (const m of t.missing.filter((x) => x.window === "due" && (isPoolSource(x.source) || isClockSource(x.source))))
    t.alert("cake_grace_ending", `${t.cakeAt}:${m.subject}:${m.what}:ending`, {
      campaign: t.campaign,
      subject: m.subject,
      epoch: Number(epoch),
    });
}
