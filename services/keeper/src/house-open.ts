/**
 * Purpose: the house-opener module (Sprint 31; Sprint 25's program side; spec 1.0 §5.3, §10; flows §3.12), the keeper
 *          in `KEEPER_MODE=house` under its own identity and the house opener's own key, a role that can do nothing but
 *          open and cancel house campaigns. Each cycle, for each period of the team's schedule that is due
 *          (house-schedule.ts): it checks the program lets the house open that kind now (the HOUSE feature, the kind's
 *          switch and the house kinds, from the config), draws the period's campaign id and **persists it before
 *          sending** (house-state.ts), looks for the campaign on-chain first (a retry after a lost answer), then builds
 *          `house_open_campaign` with its injected builder, **simulates, then sends** (landing.ts), and records what
 *          landed. A refusal or a failure raises `house_open_failed`; a retry in the same period reuses the id, so the
 *          program refuses a second opening. Off, with a log line, while `house_open_campaign`'s builder is absent (a
 *          stub until Sprint 25). A dry run simulates and persists nothing. It never sets a price or moves money. Since the
 *          fix round a refusal is final only after the campaign is read again at its id: found, with the house as its
 *          creator, the opening landed (a lost earlier send), and is recorded so. Since Sprint 33 the builder gets the
 *          config's question grid, which the question marker's address is derived on. Since Sprint 36 (lane s36f1, F2)
 *          a transient refusal (house-retry.ts: a stale price, the pause, the config changed...) keeps the period
 *          `pending` and is tried again with the same id after a doubling wait, at most `MAX_TRIES` times and never
 *          once too late for the minimum duration; it alerts only when the period is finally refused. Since the RPC
 *          credit cut of 2026-11-18 a cycle with no item in the schedule and no opening pending reads nothing.
 * Version: 0.0.6 (Sprint 56: held to Brot's market hours; 0.0.5, 2026-11-18: the idle cycle reads nothing; 0.0.4, Sprint 36: the transient refusal retried)
 * Sprint:  31 (keeper v5, the house opener); 33; 36; RPC credit cut, 2026-11-18
 */
import {
  campaignAddress,
  configAddress,
  decodeCampaign,
  decodeGlobalConfig,
  FEATURES,
  fetchRaw,
  readChainTime,
  type Cluster,
  type GlobalConfig,
} from "@brot/sdk/read";

import type { Alerter } from "./alert";
import { expiredOf, MAX_TRIES, periodEnd, transientRefusal, waitAfter, waiting } from "./house-retry";
import { dueOf, loadSchedule, type Due, type HouseSchedule } from "./house-schedule";
import { drawId, loadState, recordOf, saveState, type HouseRecord, type HouseState } from "./house-state";
import { outsideWindow } from "./house-window";
import { landItems, type LandingContext } from "./landing";
import type { V5Builders } from "./v5-builders";

export type HouseContext = {
  landing: LandingContext;
  /** The keeper's build (`keeperBuild`): whose feed list and market hours a price item is held to. */
  cluster: Cluster;
  schedulePath: string;
  statePath: string;
  builders: V5Builders;
  alerter: Alerter;
  now?: () => number;
  /** How items land: landing.ts's simulated batches; a test injects its own. */
  land?: typeof landItems;
};

export type HouseReport = {
  off: boolean;
  due: number;
  opened: number;
  wouldOpen: number;
  refused: number;
  failed: number;
  /** Transient refusals waiting for their next try in the same period (house-retry.ts). */
  retrying: number;
  skipped: { name: string; reason: string }[];
};

/** Why the house may not open `due` now, by the config; null when it may. */
export function houseClosedFor(config: GlobalConfig, due: Due, now: bigint): string | null {
  const bit = 1 << due.kind;
  if ((config.switches.featuresEnabled & FEATURES.house) === 0) return "the HOUSE feature is off";
  if ((config.switches.kindsEnabled & bit) === 0) return `the ${due.item.kind} kind is switched off`;
  if ((config.limits.houseKinds & bit) === 0) return `the ${due.item.kind} kind is not a house kind`;
  if (due.deadlineAt - now < BigInt(config.schedule.minDurationSecs))
    return "too late in its period for the minimum duration";
  return null;
}

/** Nothing can be due and nothing waits: no item in the schedule, no opening pending (a pending one may expire). */
export const houseIdle = (schedule: HouseSchedule, state: HouseState): boolean =>
  schedule.items.length === 0 && !state.openings.some((r) => r.status === "pending");

export async function houseCycle(ctx: HouseContext): Promise<HouseReport> {
  const report: HouseReport = {
    ...{ off: false, due: 0, opened: 0, wouldOpen: 0, refused: 0, failed: 0, retrying: 0 },
    skipped: [],
  };
  const build = ctx.builders.houseOpenCampaign;
  if (!build) return { ...report, off: true };
  const rpc = ctx.landing.rpc;
  const schedule = loadSchedule(ctx.schedulePath);
  const state = loadState(ctx.statePath);
  if (houseIdle(schedule, state)) return report; // the same report the reads would end in, with no credit spent
  const chain = await readChainTime(rpc);
  const raw = await fetchRaw(rpc, await configAddress());
  if (!raw) throw new Error("the program's config is not on this cluster");
  const config = decodeGlobalConfig(raw);
  const wall = () => (ctx.now ?? Date.now)();
  const save = () => (ctx.landing.dryRun ? undefined : saveState(ctx.statePath, state));
  const dues = dueOf(schedule, chain.unixTimestamp);
  // A period that ended with its opening still pending (a retry or a failure past its end): refused and alerted once.
  const expired = expiredOf(state.openings, dues);
  for (const rec of expired) {
    Object.assign(rec, { status: "refused", retry_at: null, updated_at: wall() });
    report.refused += 1;
    const detail = { name: rec.name, period: rec.period, outcome: "expired", detail: "its period ended first" };
    ctx.alerter.alert("house_open_failed", `${rec.name}:${rec.period}`, { ...detail, code: rec.last_code ?? null });
  }
  if (expired.length > 0) save();
  for (const due of dues) {
    const { name } = due.item;
    let rec: HouseRecord | null = recordOf(state, name, due.period);
    if (rec && rec.status !== "pending") continue;
    if (rec && waiting(rec, wall())) {
      report.retrying += 1; // a transient refusal's wait is not over
      continue;
    }
    report.due += 1;
    // Sprint 56's fix round (red team L1): gold and stocks open only inside Brot's window, on every cluster (the mainnet program has none).
    const outside = outsideWindow(ctx.cluster, due, chain.unixTimestamp);
    if (outside !== null) {
      if (rec === null) report.skipped.push({ name, reason: outside }); // a pending one waits, and expires with its period
      continue;
    }
    const closed = houseClosedFor(config, due, chain.unixTimestamp);
    if (closed !== null && rec === null) {
      report.skipped.push({ name, reason: closed });
      continue;
    }
    if (rec === null) {
      rec = {
        name,
        period: due.period,
        id: `${drawId()}`,
        deadline_at: `${due.deadlineAt}`,
        status: "pending",
        signature: null,
        tries: 0,
        updated_at: wall(),
      };
      state.openings.push(rec);
      save(); // the id is on disk before anything is sent
    }
    const id = BigInt(rec.id);
    const onChain = async () => {
      const raw = await fetchRaw(rpc, await campaignAddress(id));
      return raw !== null && decodeCampaign(raw).creator === ctx.landing.payer.address;
    };
    if (await onChain()) {
      Object.assign(rec, { status: "landed", updated_at: wall() });
      save();
      continue;
    }
    const ix = await build({
      ...{ opener: ctx.landing.payer.address, id, kind: due.kind, direction: due.direction, feedId: due.feedId },
      ...{ metricAccount: due.metricAccount, target: due.target, deadlineAt: due.deadlineAt, epoch: due.epoch },
      ...{ expectedParamsVersion: config.paramsVersion, questionGridSecs: config.schedule.questionDeadlineGridSecs },
    });
    const land = ctx.land ?? landItems;
    const [result] = await land(ctx.landing, [{ key: `houseOpen:${name}:${due.period}`, kind: "houseOpen", ix }]);
    rec.tries += 1;
    rec.updated_at = wall();
    // A refusal can be the program refusing the id a lost earlier send already opened: re-read before it is final.
    const refusedNow = result?.outcome === "refused" && (await onChain()) ? "landed" : result?.outcome;
    // A transient refusal waits and tries again in this period with the same id, while tries and time are left.
    const next = chain.unixTimestamp + BigInt(Math.ceil(waitAfter(rec.tries) / 1_000));
    const again =
      refusedNow === "refused" &&
      transientRefusal(result?.code) &&
      rec.tries < MAX_TRIES &&
      next < periodEnd(due) &&
      houseClosedFor(config, due, next) === null;
    // A failed send (the network) is tried again next cycle, but no more than MAX_TRIES times (red team L3).
    const outcome = again ? "retrying" : refusedNow === "failed" && rec.tries >= MAX_TRIES ? "refused" : refusedNow;
    if (refusedNow === "refused") rec.last_code = result?.code ?? null;
    if (outcome === "landed") Object.assign(rec, { status: "landed", signature: result?.signature ?? null });
    if (outcome === "refused") Object.assign(rec, { status: "refused", retry_at: null });
    if (outcome === "retrying") rec.retry_at = wall() + waitAfter(rec.tries);
    if (outcome === "landed") report.opened += 1;
    else if (outcome === "wouldSend") report.wouldOpen += 1;
    else if (outcome === "retrying") report.retrying += 1;
    else {
      report[outcome === "refused" ? "refused" : "failed"] += 1;
      const detail = { name, period: due.period, outcome: outcome ?? "failed", detail: result?.detail ?? null };
      ctx.alerter.alert("house_open_failed", `${name}:${due.period}`, detail);
    }
    save();
  }
  return report;
}
