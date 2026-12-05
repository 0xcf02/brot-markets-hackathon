/**
 * Purpose: when the keeper's day turns over (Sprint 54, lane qs, the day's stage 1; design v2 R7 with the second red team's N9). The day is the UTC day
 *          of the machine's clock and it never goes back: a clock stepped back at 00:00:01 keeps the count. It goes FORWARD only on a witness taken from a
 *          head batch (the chain's own Clock): the chain within `DAY_CLOCK_SLACK_SECS` of the machine; OR a skew (chain minus machine) that differs by under
 *          `SKEW_STABLE_SECS` between two head batches at least `SKEW_SPAN_SECS` apart AND lies within `SKEW_ANCHOR_SECS` of the skew stored at the LAST
 *          roll (N9: a machine clock that stepped a day ahead and stayed there has a steady skew an hour later; a chain that lags drifts slowly from the
 *          stored one, a step of either clock does not). Without a witness the day stays and `noRoll` says so. Pure: no clock, no file, no call.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { DAY_MS, DAY_PROPS as P } from "./day-props";

export type RollState = {
  /** The UTC day number the count belongs to. */
  day: number;
  /** The skew (chain minus machine, ms) seen at the last roll, or at the first head batch of a life that had none; null before one. */
  skewAtRollMs: number | null;
  /** The earliest head batch of a pending forward candidate: its skew and the machine's time. */
  sample: { skewMs: number; atMs: number } | null;
  /** The machine says a later day than the count's and no witness has said so: a word, never an action in stage 1. */
  noRoll: boolean;
};

export const dayOf = (ms: number): number => Math.floor(ms / DAY_MS);
export const nextMidnightMs = (ms: number): number => (dayOf(ms) + 1) * DAY_MS;

export const newRoll = (day: number, skewAtRollMs: number | null = null): RollState => ({
  day,
  skewAtRollMs,
  sample: null,
  noRoll: false,
});

/** One head batch: the machine's clock and the chain's Clock (both in ms). `rolled` says the day moved forward. */
export function observeHead(s: RollState, machineMs: number, chainMs: number): { next: RollState; rolled: boolean } {
  const skew = chainMs - machineMs;
  const near = Math.abs(skew) <= P.DAY_CLOCK_SLACK_SECS * 1_000;
  const candidate = dayOf(machineMs);
  if (candidate <= s.day) {
    // No later day: nothing to decide (a step back never lowers the day); the first sane skew becomes the anchor.
    const base = s.skewAtRollMs ?? (near ? skew : null);
    return { next: { ...s, skewAtRollMs: base, sample: null, noRoll: false }, rolled: false };
  }
  let sample = s.sample;
  let steady = false;
  if (sample && machineMs - sample.atMs >= P.SKEW_SPAN_SECS * 1_000) {
    const same = Math.abs(skew - sample.skewMs) < P.SKEW_STABLE_SECS * 1_000;
    const anchored = s.skewAtRollMs !== null && Math.abs(skew - s.skewAtRollMs) <= P.SKEW_ANCHOR_SECS * 1_000;
    steady = same && anchored;
    if (!same) sample = null;
  }
  if (near || steady) return { next: { day: candidate, skewAtRollMs: skew, sample: null, noRoll: false }, rolled: true };
  return { next: { ...s, sample: sample ?? { skewMs: skew, atMs: machineMs }, noRoll: true }, rolled: false };
}
