/**
 * Purpose: the question runs' tally (Sprint 57, lane qw, fix round: F10 closed for good, and a world that never starts): a pure class the
 *          runner and its test share. A run that ended with no error counts as PASSED only when it reached its golden check (it settled);
 *          one that did not (a refusal checked, a gap measured) counts as "refusal checked", never among the passes; an error counts as
 *          failed. After `WORLD_FAILURES_STOP` world failures in a row (the surfnet never started) the pass stops, so a broken start costs
 *          two runs and not the CI step's timeout.
 * Version: 0.1.0
 * Sprint:  57 (lane qw, fix round)
 */
import type { RunResult } from "./attempt";

export type Kind = "passed" | "refusal checked" | "failed";
/** Consecutive runs whose world failed to start after which the pass stops. */
export const WORLD_FAILURES_STOP = 2;

export class Tally {
  passed = 0;
  refused = 0;
  failed = 0;
  /** `question currency` of each failed run, in order. */
  lost: string[] = [];
  /** Runs that went by with a failed world, counting only the unbroken streak at the end. */
  worldStreak = 0;

  /** Counts one finished run and says which bucket it went to. */
  add(label: string, r: Pick<RunResult, "error" | "settled" | "worldFailed">): Kind {
    this.worldStreak = r.error !== null && r.worldFailed ? this.worldStreak + 1 : 0;
    if (r.error !== null) {
      this.failed += 1;
      this.lost.push(label);
      return "failed";
    }
    if (!r.settled) {
      this.refused += 1;
      return "refusal checked";
    }
    this.passed += 1;
    return "passed";
  }

  /** The pass is over: the world has not started `WORLD_FAILURES_STOP` times in a row. */
  get stopped() {
    return this.worldStreak >= WORLD_FAILURES_STOP;
  }

  /** The total line; `notRun` (runs left when the pass stopped) is named with the reason. */
  line(seconds: number, notRun = 0) {
    const lost = this.failed ? ` (${this.lost.join(", ")})` : "";
    const why = notRun
      ? `; STOPPED: the world did not start ${this.worldStreak} times in a row, ${notRun} runs not run`
      : "";
    return `${this.passed} runs passed, ${this.refused} refusal checked, ${this.failed} failed${lost}, ${seconds} s (${(seconds / 60).toFixed(1)} min)${why}`;
  }
}
