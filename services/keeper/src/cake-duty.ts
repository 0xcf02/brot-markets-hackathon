/**
 * Purpose: the keeper's duties for each open kind 19 campaign (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 4.1 and 6.2 to
 *          6.3), every cycle, from the Cake the cycle's batched read already holds (no read of its own): the price
 *          records a moment has made due (cake-price.ts) `SETTLE_SECS` after it, within the price grace; the pools'
 *          updates and records in their epochs (cake-pool-duty.ts); and, once the program would decide the Cake
 *          (cake-rules.ts), `cake_resolve` then `resolve_campaign` in one transaction. A missed task is retried inside
 *          its budget (cake-memory.ts). It alerts once: a record still missing as its grace ends
 *          (`cake_grace_ending`), a Cake a day before its 30-day backstop (`cake_backstop_near`), a feed Pyth's
 *          service will not serve or no service key (`cake_feed_unfetchable`), a pool update the program refuses
 *          (`cake_pool_update_failed`).
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { address, type Address } from "@solana/kit";
import { CakeState, QUESTION_CONSTANTS, Status, decodeCake, type Cake } from "@brot/sdk/read";

import type { AlertKind, Alerter } from "./alert";
import { cakeResolutionIxs } from "./cake-ix";
import { landSteps } from "./cake-land";
import type { CakeMemory } from "./cake-memory";
import { poolTasks } from "./cake-pool-duty";
import { recordPricesAt, type PriceDeps } from "./cake-price";
import {
  CAKE_KIND,
  cakeDecidable,
  feedHex,
  isPoolSource,
  isPriceSource,
  missingRecords,
  type Missing,
} from "./cake-rules";
import type { ChainView } from "./chain";
import { firstSlotOf, SLOTS_PER_EPOCH } from "./clock-rules";
import type { LandingContext } from "./landing";
import { HermesRefused } from "./pyth-hermes";

/** Seconds after a price moment before Pyth's service is asked for its first update [PROP]. */
export const SETTLE_SECS = 5n;
/** A price record still missing this close to its grace's end is alerted [PROP: one hour]. */
export const GRACE_WARN_SECS = 3_600n;
/** A pool record still missing with less than this share of its epoch left is alerted [PROP: a tenth]. */
export const POOL_WARN_SLOTS = SLOTS_PER_EPOCH / 10n;
/** A day before the 30-day backstop. */
export const BACKSTOP_WARN_SECS = 86_400n;

export type CakeDutyDeps = {
  memory: CakeMemory;
  alerter: Pick<Alerter, "alert"> | null;
  /** The price records' dependencies but the landing (the cycle's, with its dry run); `null` without a service key. */
  price: Omit<PriceDeps, "landing"> | null;
  log: (event: string, fields: Record<string, unknown>) => void;
  nowMs?: () => number;
  /** The price records' path (cake-price.ts's `recordPricesAt`); a test without Pyth's programs injects its own. */
  recordPrices?: typeof recordPricesAt;
};

export type CakeReport = { cakes: number; recorded: number; resolved: number; poolsUpdated: number; failed: number };

/** One open Cake's cycle: what its tasks share. */
export type CakeTask = {
  deps: CakeDutyDeps;
  landing: LandingContext;
  view: ChainView;
  campaign: Address;
  cakeAt: Address;
  cake: Cake;
  missing: Missing[];
  nowMs: number;
  report: CakeReport;
  alert: (kind: AlertKind, key: string, detail: Record<string, string | number>) => void;
};

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The open kind 19 campaigns of `view` with their decoded Cakes (a Cake the loader refuses is logged and skipped). */
export function openCakes(view: ChainView, log: CakeDutyDeps["log"]) {
  const out: { campaign: Address; cake: Cake; cakeAt: Address }[] = [];
  for (const { address: at, campaign } of view.campaigns) {
    if (campaign.kind !== CAKE_KIND || campaign.status !== Status.Open) continue;
    const held = view.metrics.get(campaign.metricAccount);
    if (!held) continue;
    try {
      out.push({ campaign: at, cake: decodeCake(held), cakeAt: address(campaign.metricAccount) });
    } catch (error) {
      log("cake-unreadable", { campaign: at, detail: text(error) });
    }
  }
  return out;
}

export async function cakeDuties(deps: CakeDutyDeps, landing: LandingContext, view: ChainView): Promise<CakeReport> {
  const report: CakeReport = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
  const nowMs = (deps.nowMs ?? Date.now)();
  const { unixTimestamp: now, epoch } = view.chain;
  const alert: CakeTask["alert"] = (kind, key, detail) => {
    if (deps.memory.firstAlert(`${kind}:${key}`)) deps.alerter?.alert(kind, key, detail);
  };
  for (const { campaign, cake, cakeAt } of openCakes(view, deps.log)) {
    if (cake.state !== CakeState.Open) continue; // the cycle's prefilter resolves the campaign itself
    report.cakes++;
    const limit = cake.content.deadlineAt + BigInt(QUESTION_CONSTANTS.CAKE_RESOLVE_LIMIT_SECS);
    if (now > limit - BACKSTOP_WARN_SECS) alert("cake_backstop_near", cakeAt, { campaign, backstopAt: Number(limit) });
    if (cakeDecidable(cake, now, epoch)) {
      await resolve(deps, landing, campaign, cakeAt, nowMs, report);
      continue;
    }
    const missing = missingRecords(cake, now, epoch);
    const task: CakeTask = { deps, landing, view, campaign, cakeAt, cake, missing, nowMs, report, alert };
    warnGraces(task);
    report.recorded += await prices(task);
    report.recorded += await poolTasks(task);
  }
  return report;
}

/** `cake_resolve` and `resolve_campaign` in one transaction, inside the resolution's budget. */
async function resolve(
  deps: CakeDutyDeps,
  landing: LandingContext,
  campaign: Address,
  cakeAt: Address,
  nowMs: number,
  report: CakeReport,
) {
  const key = `resolve:${cakeAt}`;
  if (!deps.memory.mayTry(key, nowMs)) return;
  const landed = await landSteps(landing, "cakeResolve", key, [await cakeResolutionIxs(cakeAt, campaign)]);
  if (landed.ok === true) {
    report.resolved++;
    deps.memory.done(key);
  } else if (landed.ok === false) {
    report.failed++;
    deps.memory.failed(key, nowMs);
    deps.log("cake-resolve", { campaign, tries: deps.memory.tries(key), detail: landed.detail });
  }
}

/** A due record still missing near its grace's end: a price an hour before, a pool in its epoch's last tenth. */
function warnGraces(t: CakeTask) {
  const { unixTimestamp: now, epoch, slot } = t.view.chain;
  for (const m of t.missing.filter((x) => x.window === "due")) {
    const key = `${t.cakeAt}:${m.subject}:${m.what}`;
    if (isPriceSource(m.source) && m.lastAt! - now < GRACE_WARN_SECS)
      t.alert("cake_grace_ending", key, { campaign: t.campaign, subject: m.subject, lastAt: Number(m.lastAt) });
    if (isPoolSource(m.source) && firstSlotOf(epoch + 1n) - slot < POOL_WARN_SLOTS)
      t.alert("cake_grace_ending", key, { campaign: t.campaign, subject: m.subject, epoch: Number(epoch) });
  }
}

/** The price records due at each moment, one request to Pyth's service per moment. */
async function prices(t: CakeTask): Promise<number> {
  const { deps, campaign, cakeAt, nowMs } = t;
  const now = t.view.chain.unixTimestamp;
  let recorded = 0;
  for (const what of [0, 1] as const) {
    const due = t.missing.filter(
      (m) => isPriceSource(m.source) && m.window === "due" && m.what === what && now >= m.at! + SETTLE_SECS,
    );
    if (due.length === 0) continue;
    if (!deps.price) {
      t.alert("cake_feed_unfetchable", `${cakeAt}:nokey`, { campaign, why: "no Pyth service key" });
      continue;
    }
    const key = `price:${cakeAt}:${what}`;
    if (!deps.memory.mayTry(key, nowMs)) continue;
    try {
      const record = deps.recordPrices ?? recordPricesAt;
      const r = await record({ ...deps.price, landing: t.landing }, cakeAt, campaign, due[0]!.at!, due);
      recorded += r.recorded.length;
      for (const s of r.unproven) deps.log("cake-unproven", { campaign, subject: s, at: Number(due[0]!.at) });
      if (r.failed) throw new Error(r.failed);
      if (r.unproven.length > 0) deps.memory.failed(key, nowMs);
      else deps.memory.done(key);
    } catch (error) {
      deps.memory.failed(key, nowMs);
      t.report.failed++;
      if (error instanceof HermesRefused && error.unfetchable)
        for (const m of due) t.alert("cake_feed_unfetchable", feedHex(m.feedId!), { campaign, status: error.status });
      deps.log("cake-price", { campaign, what, tries: deps.memory.tries(key), detail: text(error) });
    }
  }
  return recorded;
}
