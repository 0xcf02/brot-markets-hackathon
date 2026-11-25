/**
 * Purpose: one run of the keeper's duties for the pots (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2; Sprint 50,
 *          lane qs), after the Cake duties (cake-duty.ts: the records and `cake_resolve` of a pot's Cake) in the same
 *          loop (cake-runner.ts), never holding the cycle. Each pot is its own try with its own back-off
 *          (cake-memory.ts), and each step of it its own: a pot whose read, plan or landing fails is told and left for the
 *          next run, never dropped, and never stops another (Sprint 46's H3, Sprint 47's highs). A pot's pass is
 *          pot-round.ts's. The run is bounded: at most `POTS_PER_RUN` pots that sent a step (a pot that only waits, for a
 *          payout held for a missing token account or a step in its back-off, takes none of the twenty places), all inside
 *          the run's time budget, which is also checked between transactions. The pots are walked in rotation from where
 *          the last run stopped (pot-state.ts), so no fixed order starves the tail; a pot that listed its entries and
 *          moved nothing waits (1 minute doubling to 30) and is not read again until its wait is over or its account
 *          changed, so a held payout costs no read between its rechecks. The state of a pot that is gone is cleared.
 *          A pot whose own read keeps failing is alerted (`pot_read_failed`) as one whose step does (`pot_step_spent`).
 *          The review's and the contest's acts (confirm, void, contest, the stage-1 re-read) are the team's and are not here.
 * Version: 0.2.0 (the fix round: held and waiting pots take no place, rotation, the wait, the budget between transactions;
 *          0.1.1: the bound counts the pots that had work)
 * Sprint:  50 (lane qs: the pot)
 */
import type { Address } from "@solana/kit";

import type { Alerter } from "./alert";
import type { CakeMemory } from "./cake-memory";
import type { ChainView } from "./chain";
import type { LandingContext } from "./landing";
import { potPass } from "./pot-round";
import { clearGone, createPotState, fingerprint, waitKey, type PotState } from "./pot-state";
import type { UsdcState } from "./usdc-state";

export { ROUNDS, STEPS_PER_ROUND } from "./pot-round";

/** The bounds of one run [PROP]: pots that sent a step, and the run's time. */
export const POTS_PER_RUN = 20;
export const POT_BUDGET_MS = 30_000;

export type PotDutyDeps = {
  memory: CakeMemory;
  alerter: Pick<Alerter, "alert"> | null;
  log: (event: string, fields: Record<string, unknown>) => void;
  usdc?: UsdcState;
  /** The run-to-run state (pot-state.ts); made on the first run when absent. */
  state?: PotState;
  nowMs?: () => number;
  budgetMs?: number;
};
export type PotReport = { pots: number; landed: number; refused: number; failed: number; wouldSend: number };

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The pots of `view`, one run: each its own try, bounded; the report counts what was sent. */
export async function potDuties(deps: PotDutyDeps, landing: LandingContext, view: ChainView): Promise<PotReport> {
  const report: PotReport = { pots: 0, landed: 0, refused: 0, failed: 0, wouldSend: 0 };
  const clock = deps.nowMs ?? Date.now;
  const started = clock();
  const state = (deps.state ??= createPotState());
  const pots = view.pots ?? [];
  clearGone(state, deps.memory, deps.usdc, pots);
  const inBudget = () => clock() - started < (deps.budgetMs ?? POT_BUDGET_MS);
  const first = pots.length === 0 ? 0 : state.cursor % pots.length;
  state.cursor = 0;
  let busy = 0;
  for (let k = 0; k < pots.length; k++) {
    const at = pots[(first + k) % pots.length]!;
    if (busy >= POTS_PER_RUN || !inBudget()) {
      state.cursor = (first + k) % pots.length; // the next run starts where this one stopped
      break;
    }
    const key = `pot:${at.address}`;
    if (!deps.memory.mayTry(key, started)) continue;
    const print = fingerprint(at);
    const waiting = state.waits.get(at.address);
    if (waiting !== undefined) {
      if (waiting === print && !deps.memory.mayTry(waitKey(at.address), started)) continue; // still waiting: no read
      deps.memory.done(waitKey(at.address));
      state.waits.delete(at.address);
    }
    try {
      const run = { deps, landing, chain: view.chain, report, state, nowMs: started, inBudget };
      const pass = await potPass(run, at);
      deps.memory.done(key);
      if (pass.attempted > 0) [busy, report.pots] = [busy + 1, report.pots + 1];
      if (!pass.progress && (pass.listed || pass.attempted > 0)) {
        deps.memory.failed(waitKey(at.address), started); // it moved nothing: wait, unless its account changes
        state.waits.set(at.address, print);
      }
    } catch (error) {
      report.failed++;
      [busy, report.pots] = [busy + 1, report.pots + 1];
      const spent = deps.memory.failed(key, started);
      deps.log("pot-error", { pot: at.address as Address, tries: deps.memory.tries(key), detail: text(error) });
      if (spent) deps.alerter?.alert("pot_read_failed", at.address, { tries: deps.memory.tries(key) });
    }
  }
  return report;
}
