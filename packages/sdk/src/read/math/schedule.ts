/**
 * Purpose: which durations a campaign may have, when its entries close, how long its review window lasts and when its
 *          seeder window ends, from the config's schedule and limits sections (V5-PROGRAM-SPEC sections 5.4 and 5.6).
 *          Mirrors programs/brot-markets/src/math/schedule.rs.
 * Version: 0.3.0 (Sprint 27: `seederUntil`; 0.2.0, Sprint 24: the schedule section at run time)
 * Sprint:  05 (SDK: the math mirror); 24; 27
 *
 * ```text
 * floor         = min(entry_close_floor_secs, duration × entry_close_short_bps ÷ 10,000)
 * close_before  = max(1, clamp(duration × entry_close_bps ÷ 10,000, floor, entry_close_cap_secs))
 * review_window = clamp(duration × review_multiplier, review_min_secs, review_max_secs)
 * ```
 *
 * Each share is rounded down before the clamp. The schedule is the config's (`GlobalConfig.schedule`), so a preview
 * computes with the section the opening will read; the campaign then keeps its own entry close and review window.
 */
import { refuse } from "../errors";
import { argI64, i128, maxBig, minBig, toI64 } from "./integers";

/** The schedule section's fields the math reads (`ScheduleParams`, as the Codama decoder names them). */
export type Schedule = {
  readonly minDurationSecs: number;
  readonly maxDurationSecs: number;
  readonly entryCloseBps: number;
  readonly entryCloseFloorSecs: number;
  readonly entryCloseShortBps: number;
  readonly entryCloseCapSecs: number;
  readonly reviewMultiplier: number;
  readonly reviewMinSecs: number;
  readonly reviewMaxSecs: number;
};

/** V5-PROGRAM-SPEC section 3.2's defaults, the values both initialization files set. */
export const DEFAULT_SCHEDULE: Schedule = Object.freeze({
  minDurationSecs: 900,
  maxDurationSecs: 0,
  entryCloseBps: 500,
  entryCloseFloorSecs: 86_400,
  entryCloseShortBps: 2_500,
  entryCloseCapSecs: 604_800,
  reviewMultiplier: 6,
  reviewMinSecs: 5_400,
  reviewMaxSecs: 21_600,
});

/**
 * The duration `deadline_at − opens_at` is at least `minDurationSecs` (`DurationTooShort`; a deadline in the past is
 * too short) and, when `maxDurationSecs` is set, at most it (`DurationTooLong`) (`check_duration`).
 */
export function checkDuration(opensAt: bigint, deadlineAt: bigint, schedule: Schedule): void {
  const duration = argI64(deadlineAt, "deadlineAt") - argI64(opensAt, "opensAt");
  if (duration < BigInt(schedule.minDurationSecs)) refuse("DurationTooShort");
  if (schedule.maxDurationSecs !== 0 && duration > BigInt(schedule.maxDurationSecs)) refuse("DurationTooLong");
}

const share = (duration: bigint, bps: number) => i128(duration * BigInt(bps)) / 10_000n;

/** How many seconds before the deadline entries close, for a positive `duration` (`close_before`). */
export function closeBefore(duration: bigint, schedule: Schedule): bigint {
  const floor = minBig(share(duration, schedule.entryCloseShortBps), BigInt(schedule.entryCloseFloorSecs));
  const lead = minBig(maxBig(share(duration, schedule.entryCloseBps), floor), BigInt(schedule.entryCloseCapSecs));
  return maxBig(lead, 1n);
}

/** A duration `checkDuration` refuses is `MathOverflow` in the two functions below, as in the program. */
function accepted(opensAt: bigint, deadlineAt: bigint, schedule: Schedule): bigint {
  try {
    checkDuration(opensAt, deadlineAt, schedule);
  } catch (error) {
    if (error instanceof RangeError) throw error;
    refuse("MathOverflow");
  }
  return deadlineAt - opensAt;
}

/** The moment entries close (`entries_close_at`): `deadline_at − close_before`. */
export function entriesCloseAt(opensAt: bigint, deadlineAt: bigint, schedule: Schedule): bigint {
  const duration = accepted(opensAt, deadlineAt, schedule);
  return toI64(i128(deadlineAt - closeBefore(duration, schedule)));
}

/** The review window a campaign copies at opening, in seconds (`review_window_secs`). */
export function reviewWindowSecs(opensAt: bigint, deadlineAt: bigint, schedule: Schedule): number {
  const duration = accepted(opensAt, deadlineAt, schedule);
  const window = i128(duration * BigInt(schedule.reviewMultiplier));
  return Number(minBig(maxBig(window, BigInt(schedule.reviewMinSecs)), BigInt(schedule.reviewMaxSecs)));
}

/**
 * The end of the seeder window a campaign copies at opening (`seeder_until`, Sprint 27, V5-PROGRAM-SPEC section 5.6):
 * `opens_at + (entries_close_at − opens_at) × seeder_window_bps ÷ 10,000`, the share rounded down. A seeder entry is
 * refused from that moment on (`SeederWindowClosed`).
 */
export function seederUntil(opensAt: bigint, entriesCloseAt: bigint, seederWindowBps: number): bigint {
  const window = argI64(entriesCloseAt, "entriesCloseAt") - argI64(opensAt, "opensAt");
  return toI64(i128(opensAt + share(window, seederWindowBps)));
}
