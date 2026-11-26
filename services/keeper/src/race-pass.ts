/**
 * Purpose: the races' pass of a run (Sprint 51 fix round, lane qs; red team M3): every open race pot's scan, after the other
 *          duties of the run, F9's crossings and the price moments, in its own time budget, so a long catch-up never starves a
 *          later Cake, kind 19's records or a crossing (which a race scan once could, inside the run's shared 40 s). The most
 *          urgent race goes first (the nearest book close), each in its own never-throwing try (`touchTasks`), and the scans of
 *          Cakes no longer open are forgotten. `raceClosed` is called by cake-duty.ts in the cycle that finds a book closed.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import type { CakeDutyDeps, CakeReport, CakeTask } from "./cake-duty";
import { confirm, touchTasks } from "./race-duty";
import { pruneScans, scanOf } from "./race-state";
import { raceClosed } from "./race-alerts";

/** The races' share of one run's time [PROP]: 15 s, beyond the run's 40 s. */
export const RACE_BUDGET_MS = 15_000;

/** Runs the scans of `tasks`, nearest book close first, within the races' own budget; returns the touches landed. */
export async function racePass(
  deps: CakeDutyDeps,
  tasks: CakeTask[],
  open: ReadonlySet<string> | null, // null: the cycle read no pots, so nothing is forgotten
  report: CakeReport,
) {
  const clock = deps.nowMs ?? Date.now;
  const until = clock() + (deps.budgetMs ?? RACE_BUDGET_MS);
  let recorded = 0;
  for (const task of [...tasks].sort((a, b) => Number(a.cake.bookClosesAt - b.cake.bookClosesAt))) {
    if (clock() >= until) break;
    recorded += await touchTasks(task, until);
  }
  report.recorded += recorded;
  if (open && pruneScans(deps.memory.race, open)) deps.memory.persistRace?.();
}

/** The book of a race is found closed: anything unread or unrecorded is alerted before the resolution. */
export function closedRace(t: CakeTask) {
  const scan = scanOf(t.deps.memory.race, t.cakeAt);
  confirm(t, scan); // a touch or stamp the chain shows by now is no longer pending
  raceClosed(t, scan, t.view.chain.unixTimestamp);
}
