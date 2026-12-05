/**
 * Purpose: the races' pass of a run (Sprint 51 fix round, lane qs; red team M3): every open race pot's scan, after the other
 *          duties of the run, F9's crossings and the price moments, in its own time budget, so a long catch-up never starves a
 *          later Cake, kind 19's records or a crossing (which a race scan once could, inside the run's shared 40 s). The most
 *          urgent race goes first (the nearest book close), each in its own never-throwing try (`touchTasks`), and the scans of
 *          Cakes no longer open are forgotten. `raceClosed` is called by cake-duty.ts in the cycle that finds a book closed.
 *          `watchRaces` (delta round, red team D2) alerts EVERY open race pot's marks every cycle, before the cycle's duties and
 *          apart from this pass: a race the pass never reaches (its budget spent by a catching-up race, the duties' time spent,
 *          another duty's throw) is still alerted before its book closes. It needs no scan and no network.
 *          Since Sprint 54 the races in step go before the ones catching up (`catchingUp`): the nearest book close decides within each group.
 * Version: 0.4.0 (Sprint 54: in step first, at most half the minute's requests while one catches up; 0.3.0, in step first; 0.2.0, the delta round; 0.1.0, the fix round)
 * Sprint:  51 (lane qs: the fix round, the delta round); 54
 */
import { CakeState } from "@brot/sdk/read";

import type { CakeDutyDeps, CakeReport, CakeTask } from "./cake-duty";
import { confirm, touchTasks } from "./race-duty";
import { bookOpen, isRace, minutesBehind, priceSubjects } from "./race-rules";
import { pruneScans, scanOf, type RaceScans } from "./race-state";
import { raceClosed, raceWarn, RACE_SETTLE_SECS, SCAN_MINUTES_PER_RUN } from "./race-alerts";
import { vetScan } from "./race-vet";

/** The races' share of one run's time [PROP]: 15 s, beyond the run's 40 s. */
export const RACE_BUDGET_MS = 15_000;

/**
 * Sprint 54 (carried since Sprint 52, red team M6): a race IN STEP, whose unread minutes fit one run's scan (`SCAN_MINUTES_PER_RUN`), costs a
 * request or two, so it is served before a race catching up, which can spend the whole budget and the request cap; a race whose scan is not
 * started (no frontier yet) is behind by its whole length. A task that is no race has no scan to wait for.
 */
export function catchingUp(t: Pick<CakeTask, "cake" | "cakeAt" | "view">, scans: RaceScans): boolean {
  if (!isRace(t.cake)) return false;
  const done = scans.get(t.cakeAt)?.frontier ?? null;
  return minutesBehind(t.cake, t.view.chain.unixTimestamp, RACE_SETTLE_SECS, done) > SCAN_MINUTES_PER_RUN;
}

/** Runs the scans of `tasks`, the races in step first, then nearest book close first, within the races' own budget; returns the touches landed. */
export async function racePass(
  deps: CakeDutyDeps,
  tasks: CakeTask[],
  open: ReadonlySet<string> | null, // null: the cycle read no pots, so nothing is forgotten
  report: CakeReport,
  kept: ReadonlySet<string> = new Set(), // Sprint 56: pots in review or contested, whose scan keeps its `late` (race-state.ts `lateKept`)
) {
  const clock = deps.nowMs ?? Date.now;
  const until = clock() + (deps.budgetMs ?? RACE_BUDGET_MS);
  let recorded = 0;
  const behind = new Map(tasks.map((t) => [t, catchingUp(t, deps.memory.race)] as const));
  const order = (a: CakeTask, b: CakeTask) =>
    Number(behind.get(a)!) - Number(behind.get(b)!) || Number(a.cake.bookClosesAt - b.cake.bookClosesAt);
  // The red team's L7: with a race catching up, the races in step may use at most half of the minute's requests, so "in step first" cannot starve it.
  const [cap, anyBehind] = [deps.memory.raceCap, [...behind.values()].some(Boolean)];
  try {
    for (const task of [...tasks].sort(order)) {
      if (clock() >= until) break;
      cap.stepLimit = anyBehind && !behind.get(task) ? Math.ceil(cap.perMin / 2) : null;
      recorded += await touchTasks(task, until);
    }
  } finally {
    cap.stepLimit = null;
  }
  report.recorded += recorded;
  if (open && pruneScans(deps.memory.race, open, kept)) deps.memory.persistRace?.();
}

/** The book of a race is found closed: anything unread or unrecorded is alerted before the resolution. */
export function closedRace(t: CakeTask) {
  const scan = scanOf(t.deps.memory.race, t.cakeAt);
  confirm(t, scan); // a touch or stamp the chain shows by now is no longer pending
  raceClosed(t, scan, t.view.chain.unixTimestamp);
}

/** The open pots' races as the cycle read them: what the watch needs of each. */
type Watched = Pick<CakeTask, "campaign" | "cakeAt" | "cake" | "reviewSecs"> & { pot: boolean };

/** Every open race pot's alerts, every cycle, whatever the pass reaches: a race with no scan yet is alerted from its Cake alone. */
export function watchRaces(deps: CakeDutyDeps, cakes: Watched[], now: bigint, alert: CakeTask["alert"], dry = false) {
  for (const c of cakes) {
    if (!c.pot || !isRace(c.cake) || c.cake.state !== CakeState.Open || !bookOpen(c.cake, now)) continue;
    try {
      const scan = scanOf(deps.memory.race, c.cakeAt);
      const { campaign, cakeAt, cake } = c;
      if (vetScan({ campaign, cakeAt, cake, alert, deps }, scan, now)) deps.memory.persistRace?.();
      raceWarn({ ...c, alert }, scan, now, priceSubjects(cake).length > 0 ? "touch" : "stamp", dry);
    } catch (error) {
      deps.log("race-watch-failed", {
        campaign: c.campaign,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
