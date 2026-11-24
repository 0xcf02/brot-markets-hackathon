/**
 * Purpose: the Cake duties' own loop (Sprint 47's fix round; diff audit H1, red team H1) [ORCH 2026-11-24]: the cycle
 *          kicks a run after its resolve, contest, settlement, Pyth and pool tasks, with the view it read, and goes on
 *          at once; one run at a time (a kick while one runs is skipped), so the duties never hold the cycle, its
 *          kind 0 YES proofs or the Clock duties' plan. A run is the duties (cake-duty.ts, within their time budget)
 *          and then, unless the duties are backstop-only, the hourly scan (cake-scan.ts). The cycle reports the last
 *          finished run.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the fix round)
 */
import { cakeDuties, type CakeDutyDeps, type CakeReport } from "./cake-duty";
import { cakeScan, type ScanReport } from "./cake-scan";
import type { ChainView } from "./chain";
import type { LandingContext } from "./landing";

export type CakeRunReport = { duties: CakeReport; scan: ScanReport; ms: number } | { error: string };

export type CakeRunner = {
  /** Starts a run on `view` unless one is running; whether it started. Never waits for the run. */
  kick(view: ChainView, landing: LandingContext): boolean;
  /** The last finished run's report. */
  last(): CakeRunReport | null;
  /** Resolves when no run is in flight (tests, a clean stop). */
  idle(): Promise<void>;
};

export function createCakeRunner(deps: CakeDutyDeps): CakeRunner {
  const clock = deps.nowMs ?? Date.now;
  let running: Promise<void> | null = null;
  let last: CakeRunReport | null = null;
  return {
    kick(view, landing) {
      if (running) return false;
      running = (async () => {
        const started = clock();
        try {
          const duties = await cakeDuties(deps, landing, view);
          const scan = deps.backstopOnly ? null : await cakeScan(deps.memory, landing, view, clock(), deps.log);
          last = { duties, scan, ms: clock() - started };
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
