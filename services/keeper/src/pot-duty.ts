/**
 * Purpose: one run of the keeper's duties for the pots (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2; Sprint 50,
 *          lane qs), after the Cake duties (cake-duty.ts: the records and `cake_resolve` of a pot's Cake) in the same
 *          loop (cake-runner.ts), never holding the cycle. Each pot is its own try with its own back-off
 *          (cake-memory.ts), and each step of it its own: a pot whose read, plan or landing fails is told and left for the
 *          next run, never dropped, and never stops another (Sprint 46's H3, Sprint 47's highs). A pot's turn is bounded:
 *          at most `POTS_PER_RUN` pots with work, `ROUNDS` re-plans of each (tally pages, the snapshot, each payment, the close),
 *          `STEPS_PER_ROUND` steps in a round, all inside the run's time budget; a pot's entries are listed only when its
 *          plan needs them. The plan is pot-plan.ts's; every instruction is the SDK's (pot-usdc.ts), every wallet a stored
 *          one. A USDC pot goes through pot-usdc.ts (the token tail, the escrow path for a frozen or given-away account).
 *          A step that spent its tries is alerted (`pot_step_spent`) while it goes on every 6 hours.
 *          The review's and the contest's acts (confirm, void, contest, the stage-1 re-read) are the team's and are not here.
 * Version: 0.1.1 (the bound counts the pots that had work, so a pot waiting on its deadline never starves another)
 * Sprint:  50 (lane qs: the pot)
 */
import type { Address } from "@solana/kit";
import { Currency, decodeCake, decodePot, type ChainTime } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import { withRetry } from "./backoff";
import type { CakeMemory } from "./cake-memory";
import { fetchMany, type ChainView } from "./chain";
import { landItems, type ItemResult, type LandingContext } from "./landing";
import { listPotEntries, type PotAt } from "./pot-chain";
import { needsPotEntries, planPot, potStepKey, type PotStep } from "./pot-plan";
import { itemOf, landPotUsdc } from "./pot-usdc";
import { createUsdcState, type UsdcState } from "./usdc-state";

/** The bounds of one run [PROP]: pots, re-plans of a pot, steps a round, and the run's time. */
export const POTS_PER_RUN = 20;
export const ROUNDS = 6;
export const STEPS_PER_ROUND = 24;
export const POT_BUDGET_MS = 30_000;

export type PotDutyDeps = {
  memory: CakeMemory;
  alerter: Pick<Alerter, "alert"> | null;
  log: (event: string, fields: Record<string, unknown>) => void;
  usdc?: UsdcState;
  nowMs?: () => number;
  budgetMs?: number;
};
export type PotReport = { pots: number; landed: number; refused: number; failed: number; wouldSend: number };

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `at` as the chain holds it now; null once its account is closed. */
async function reread(landing: LandingContext, at: PotAt): Promise<PotAt | null> {
  const { accounts } = await withRetry(() => fetchMany(landing.rpc, [at.address, at.cakeAt]));
  const held = accounts.get(at.address) ?? null;
  if (held === null) return null;
  const cake = accounts.get(at.cakeAt) ?? null;
  let decoded = null;
  try {
    decoded = cake === null ? null : decodeCake(cake);
  } catch {
    decoded = null;
  }
  return { ...at, pot: decodePot(held), cake: decoded };
}

/** One pot's rounds: plan, land, read it again while something landed; whether it had any work (a read or a step). */
async function potOne(
  deps: PotDutyDeps,
  landing: LandingContext,
  first: PotAt,
  chain: ChainTime,
  report: PotReport,
): Promise<boolean> {
  const nowMs = (deps.nowMs ?? Date.now)();
  let at: PotAt | null = first;
  let worked = false;
  for (let round = 0; round < ROUNDS && at !== null; round++) {
    const current: PotAt = at;
    const listed = needsPotEntries(current);
    worked ||= listed;
    const entries = listed ? await withRetry(() => listPotEntries(landing.rpc, current.address)) : null;
    const steps = planPot(current, entries, chain).filter((s) => deps.memory.mayTry(potStepKey(s), nowMs));
    const eligible = steps.slice(0, STEPS_PER_ROUND);
    if (eligible.length === 0) return worked;
    worked = true;
    const results = await land(deps, landing, current, eligible);
    for (const r of results) record(deps, current, r, nowMs, report);
    if (!results.some((r) => r.outcome === "landed")) return worked;
    at = await reread(landing, current);
  }
  return worked;
}

/** The round's steps landed: a SOL pot through the plain landing, a USDC pot through its token tail. */
async function land(deps: PotDutyDeps, landing: LandingContext, at: PotAt, steps: readonly PotStep[]) {
  if (at.pot.currency === Currency.Usdc) {
    const alert = (pot: string, detail: Record<string, string | number>) =>
      deps.alerter?.alert("payout_held", pot, detail);
    const usdc = deps.usdc ?? (deps.usdc = createUsdcState());
    return landPotUsdc({ landing, usdc, alert }, at.address, at.pot.mint, steps);
  }
  return landItems(landing, await Promise.all(steps.map((s) => itemOf(s, null))));
}

/** One result: a landed step is done, a refused or failed one backs off (alerted once its tries are spent). */
function record(deps: PotDutyDeps, at: PotAt, r: ItemResult, nowMs: number, report: PotReport) {
  report[r.outcome === "landed" ? "landed" : r.outcome]++;
  if (r.outcome === "landed") return void deps.memory.done(r.key);
  if (r.outcome === "wouldSend") return void deps.memory.failed(r.key, nowMs); // a dry run is a try
  const spent = deps.memory.failed(r.key, nowMs);
  deps.log(`pot-${r.outcome}`, { pot: at.address, step: r.key, detail: r.detail, tries: deps.memory.tries(r.key) });
  if (spent) deps.alerter?.alert("pot_step_spent", at.address, { step: r.key, tries: deps.memory.tries(r.key) });
}

/** The pots of `view`, one run: each its own try, bounded; the report counts what was sent. */
export async function potDuties(deps: PotDutyDeps, landing: LandingContext, view: ChainView): Promise<PotReport> {
  const report: PotReport = { pots: 0, landed: 0, refused: 0, failed: 0, wouldSend: 0 };
  const clock = deps.nowMs ?? Date.now;
  const started = clock();
  let busy = 0;
  // A pot with nothing to do costs nothing (the plan is pure), so only the pots that read or sent count to the bound.
  for (const at of view.pots ?? []) {
    if (busy >= POTS_PER_RUN || clock() - started >= (deps.budgetMs ?? POT_BUDGET_MS)) break;
    const key = `pot:${at.address}`;
    if (!deps.memory.mayTry(key, started)) continue;
    try {
      if (await potOne(deps, landing, at, view.chain, report)) [busy, report.pots] = [busy + 1, report.pots + 1];
      deps.memory.done(key);
    } catch (error) {
      report.failed++;
      [busy, report.pots] = [busy + 1, report.pots + 1];
      deps.memory.failed(key, started);
      deps.log("pot-error", { pot: at.address as Address, tries: deps.memory.tries(key), detail: text(error) });
    }
  }
  return report;
}
