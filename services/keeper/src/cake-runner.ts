/**
 * Purpose: the Cake duties' own loop (Sprint 47's fix round; diff audit H1, red team H1) [ORCH 2026-11-24]: the cycle
 *          kicks a run after its resolve, contest, settlement, Pyth and pool tasks, with the view it read, and goes on
 *          at once; one run at a time (a kick while one runs is skipped), so the duties never hold the cycle, its
 *          kind 0 YES proofs or the Clock duties' plan. A run is the duties (cake-duty.ts, within their time budget)
 *          and then, unless the duties are backstop-only, the hourly scan (cake-scan.ts). The cycle reports the last
 *          finished run. Since Sprint 50 a run ends with the pots' duties (pot-duty.ts): the tally, the snapshot, the
 *          payments and the close, each pot its own try.
 *          Since Sprint 51 a run also plans F9's Clock crossings (crossing-duty.ts) after the duties.
 *          Since Sprint 53 the runner also tells the pace which pots are waiting (`waiting`, pot-waiting.ts).
 * Version: 0.4.0 (Sprint 53: `waiting`; 0.3.0, Sprint 51: the crossings; 0.2.0, Sprint 50: the pots; 0.1.0)
 * Sprint:  47 (lane qs: the fix round); 50; 51; 53
 */
import { cakeDuties, openCakes, type CakeDutyDeps, type CakeReport, type CakeTask } from "./cake-duty";
import { watchGuess } from "./guess-alerts";
import { pruneClaims } from "./guess-radius";
import { racePass } from "./race-pass";
import { lateKept } from "./race-keep";
import { cakeScan, type ScanReport } from "./cake-scan";
import type { ChainView } from "./chain";
import { onLane } from "./day-wire";
import type { LandingContext } from "./landing";
import { potDuties, type PotReport } from "./pot-duty";
import type { Waiting } from "./pot-pace";
import { callBudgetOf } from "./call-budget";
import { potWaiting } from "./pot-waiting";

export type CakeRunReport =
  { duties: CakeReport; scan: ScanReport; pots: PotReport | null; ms: number } | { error: string };

export type CakeRunner = {
  /** Starts a run on `view` unless one is running; whether it started. Never waits for the run. */
  kick(view: ChainView, landing: LandingContext): boolean;
  /** The last finished run's report. */
  last(): CakeRunReport | null;
  /** Resolves when no run is in flight (tests, a clean stop). */
  idle(): Promise<void>;
  /** Sprint 53: the chain second a pot's duties wait until (a spent daily bound, a back-off), for the pace; null: not waiting. */
  waiting: Waiting;
  /** Sprint 53's fix round (D27): whether the day's call budget is spent, so an open pot no longer holds the cycle hot (call-budget.ts). */
  calm(): boolean;
};

export function createCakeRunner(deps: CakeDutyDeps): CakeRunner {
  const clock = deps.nowMs ?? Date.now;
  let running: Promise<void> | null = null;
  let last: CakeRunReport | null = null;
  return {
    waiting: potWaiting(deps, clock),
    calm: () => callBudgetOf(deps.memory).spent(clock()),
    kick(view, landing) {
      if (running) return false;
      running = (async () => {
        const started = clock();
        try {
          watchGuess(deps, view); // Sprint 52: a stuck guess pot is heard of in hours, whatever the duties below do (no read)
          pruneClaims(deps.memory, view.pots, clock()); // the claims of pots no longer counting (the Cake not open, the radius confirmed) are forgotten (no read)
          const races: CakeTask[] = [];
          const duties = await cakeDuties(deps, landing, view, races);
          // Sprint 51: F9's crossings are planned first of what follows: their moment is timed to the slot, not the run.
          if (deps.crossings && !deps.backstopOnly)
            await deps.crossings.plan(view, onLane(landing, "W"), started).catch((error: unknown) => {
              deps.log("crossing-error", { detail: error instanceof Error ? error.message : String(error) });
            });
          // Then the races' scans, in their own budget (race-pass.ts): never ahead of a crossing's plan.
          await racePass(
            deps,
            races,
            view.pots ? new Set(openCakes(view, deps.log).map((c) => c.cakeAt)) : null,
            duties,
            lateKept(view.pots),
          );
          const scan = deps.backstopOnly ? null : await cakeScan(deps.memory, landing, view, clock(), deps.log);
          const pots = deps.pot ? await potDuties(deps.pot, onLane(landing, "Q"), view) : null;
          last = { duties, scan, pots, ms: clock() - started };
        } catch (error) {
          last = { error: error instanceof Error ? error.message : String(error) };
        } finally {
          running = null;
        }
      })();
      return true;
    },
    last: () => last,
    idle: () => running ?? Promise.resolve(),
  };
}
