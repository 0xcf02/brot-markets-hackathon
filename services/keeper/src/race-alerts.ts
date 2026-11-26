/**
 * Purpose: the race's alerts (Sprint 51 fix round, lane qs; red team H3, H4, L1; diff audit M2, L5): a person is told, with
 *          time to act, whenever the book will close with a minute up to the first recorded touch (to the deadline when none
 *          is) unread. One alert kind, `race_scan_behind`, with a `stage`: `unreadable` at once for minutes the service holds no
 *          update for (holes), `stuck` once a read has failed for five minutes whatever the size of the backlog, `touch_unrecorded`
 *          for a found touch not on the chain after three tries or with ten minutes of the book left, `touch_refused_late` at once
 *          for a touch the program refused because the book had closed, `closing` at 6 h, 1 h, 10 min and 1 min before
 *          `book_closes_at` while anything is unread or unrecorded, and `closed_incomplete` in the cycle the book is found closed
 *          with something unread (raised by cake-duty.ts before the resolution). Each key names its episode (the hole's first
 *          minute, the stuck read's start, the mark), so a second outage on the same race alerts again, and a restart alerts
 *          again only for what is still true. Every detail carries the pot, the unread minutes, the book's close, the review's
 *          end (the book's close plus the review window the pot copied) and the runbook.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import type { CakeTask } from "./cake-duty";
import { decisiveMinute, minuteOf, priceSubjects, targetsKnown } from "./race-rules";
import { MINUTE_SECS, unreadHoles, type RaceScan } from "./race-state";

/** The scan's settle delay (a minute's update exists this long after it) and a run's most minutes, shared with race-duty.ts. */
export const RACE_SETTLE_SECS = 5n;
export const SCAN_MINUTES_PER_RUN = 30;
/** Seconds before the book's close at which a still-incomplete race is alerted again: 6 h, 1 h, 10 min, 1 min [PROP]. */
export const CLOSING_MARKS_SECS = [21_600n, 3_600n, 600n, 60n];
/** A read that has failed this long is `stuck`, whatever the backlog [PROP]. */
export const STUCK_ALERT_SECS = 300n;
/** A found touch not on the chain with this much of the book left is alerted at once [PROP]. */
export const TOUCH_URGENT_SECS = 600n;

/** What is unread now: holes, the span still to read, a read stuck, a touch unrecorded. */
export function unreadOf(t: CakeTask, scan: RaceScan, now: bigint) {
  const limit = minuteOf(decisiveMinute(t.cake));
  const holes = unreadHoles(scan, limit);
  // Not `minutesBehind`: that is null-safe for a closed book, and a book closed on an unread span is what this counts.
  const first = scan.frontier === null ? minuteOf(t.cake.content.opensAt) : scan.frontier + MINUTE_SECS;
  const to = [minuteOf(now - RACE_SETTLE_SECS), limit, minuteOf(t.cake.content.deadlineAt)].reduce((a, b) =>
    a < b ? a : b,
  );
  const scanned = priceSubjects(t.cake).length > 0 && targetsKnown(t.cake); // a race on curves has no minute to read
  const behind = scanned && first <= to ? Number((to - first) / MINUTE_SECS) + 1 : 0;
  return { holes, behind, any: holes.count > 0 || scan.stuck !== null || scan.pending !== null || scan.late !== null };
}

function detailOf(t: CakeTask, scan: RaceScan, now: bigint, stage: string): Record<string, string | number> {
  const u = unreadOf(t, scan, now);
  const reviewEnds = t.cake.bookClosesAt + BigInt(t.reviewSecs ?? 0);
  const out: Record<string, string | number> = {
    campaign: t.campaign,
    stage,
    unreadMinutes: u.holes.count + u.behind,
    bookClosesAt: Number(t.cake.bookClosesAt),
    reviewEndsAt: Number(reviewEnds),
    runbook: "race-scan-behind",
  };
  if (u.holes.first !== null) [out.firstHole, out.lastHole] = [Number(u.holes.first), Number(u.holes.last)];
  return out;
}

/** The alerts of one run of a race, after its scan. */
export function raceWarn(t: CakeTask, scan: RaceScan, now: bigint, what: "touch" | "stamp" = "touch") {
  const { cakeAt } = t;
  const left = t.cake.bookClosesAt - now;
  const say = (key: string, stage: string, extra: Record<string, string | number> = {}) =>
    t.alert("race_scan_behind", `${cakeAt}:${key}`, { ...detailOf(t, scan, now, stage), what, ...extra });
  const u = unreadOf(t, scan, now);
  if (u.holes.count > 0)
    say(`hole:${u.holes.first}`, "unreadable", { why: "the price service holds no update for them" });
  if (scan.stuck && now - scan.stuck.since >= STUCK_ALERT_SECS)
    say(`stuck:${scan.stuck.since}`, "stuck", { minute: Number(scan.stuck.minute), why: scan.stuck.why });
  if (scan.pending && (scan.tries.count >= 3 || left <= TOUCH_URGENT_SECS))
    say(`touch:${scan.pending.minute}`, "touch_unrecorded", { minute: Number(scan.pending.minute) });
  if (scan.late)
    say(`late:${scan.late.minute}`, "touch_refused_late", {
      subject: scan.late.subject,
      minute: Number(scan.late.minute),
      step: "open the contest at stage 1 with the touch's proof",
    });
  if (u.any || u.behind > SCAN_MINUTES_PER_RUN) {
    const mark = [...CLOSING_MARKS_SECS].reverse().find((m) => left <= m);
    if (mark !== undefined) say(`closing:${mark}`, "closing");
  }
}

/** The cycle that finds the book closed: anything unread is said once, with the review's end, before the resolution. */
export function raceClosed(t: CakeTask, scan: RaceScan, now: bigint) {
  const u = unreadOf(t, scan, now);
  if (u.any || u.behind > 0)
    t.alert("race_scan_behind", `${t.cakeAt}:closed`, {
      ...detailOf(t, scan, now, "closed_incomplete"),
      step: "open the contest at stage 1 with the earliest touch the keeper could not record",
    });
}
