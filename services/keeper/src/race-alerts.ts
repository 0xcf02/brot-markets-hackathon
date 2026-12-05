/**
 * Purpose: the race's alerts (Sprint 51 fix round and delta round, lane qs; red team H3, H4, L1, D1, D2, D5, D10; diff audit M2,
 *          L5): a person is told, with time to act, whenever the book will close with a minute up to the first recorded touch (to
 *          the deadline when none is) unread. One alert kind, `race_scan_behind`, with a `stage`: `unreadable` at once for minutes
 *          the service holds no update for (holes), `stuck` once a read has failed for five minutes whatever the size of the
 *          backlog, `touch_unrecorded` for a found touch not on the chain after three tries or with ten minutes of the book left,
 *          `touch_refused_late` at once for a touch the program refused because the book had closed, `book_touch_unread` at once
 *          when another hand's touch is in the book and minutes before it are unread here, `closing` at 6 h, 1 h, 10 min and 1 min
 *          before `book_closes_at` while anything is unread or unrecorded (within ten minutes of the close any unread minute), and
 *          `closed_incomplete` in the cycle the book is found closed with something unread (raised by cake-duty.ts before the
 *          resolution). The keys name the BOOK'S CLOSE and the episode (a hole's own number, the stuck read's start), so a book
 *          that moves (the first touch lowers its close) says its marks again, and a second outage alerts again; a long episode is
 *          said again every six hours until it ends; a restart alerts again only for what is still true. `raceWarn` needs no scan
 *          and no network: race-pass.ts calls it for every open race every cycle, apart from the scan pass. Every detail carries
 *          the pot, the unread minutes, the book's close, the review's end (the close plus the review window the pot copied) and
 *          the runbook.
 * Version: 0.2.0 (the delta round; 0.1.0, the fix round)
 * Sprint:  51 (lane qs: the delta round)
 */
import type { CakeTask } from "./cake-duty";
import { decisiveMinute, firstMinute, minuteOf, priceSubjects, targetsKnown } from "./race-rules";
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
/** A race the request cap or a 429 pause has kept from reading this long is `rate_limited` [PROP]. */
export const DEFERRED_ALERT_SECS = 300n;
/** A long episode (a stuck read, a hole) says its alert again this often until it ends [PROP]. */
export const REPEAT_SECS = 21_600n;

/** What an alert needs of a race's task: the watch builds this much from the cycle's Cake, with no scan behind it. */
export type Warned = Pick<CakeTask, "cake" | "cakeAt" | "campaign" | "reviewSecs" | "alert">;

/** What is unread now: holes, the span still to read, a read stuck, a touch unrecorded. */
export function unreadOf(t: Pick<CakeTask, "cake">, scan: RaceScan, now: bigint) {
  const limit = minuteOf(decisiveMinute(t.cake));
  const holes = unreadHoles(scan, limit);
  // Not `minutesBehind`: that is null-safe for a closed book, and a book closed on an unread span is what this counts.
  const first = scan.frontier === null ? firstMinute(t.cake) : scan.frontier + MINUTE_SECS;
  const to = [minuteOf(now - RACE_SETTLE_SECS), limit, minuteOf(t.cake.content.deadlineAt)].reduce((a, b) =>
    a < b ? a : b,
  );
  const scanned = priceSubjects(t.cake).length > 0 && targetsKnown(t.cake); // a race on curves has no minute to read
  const behind = scanned && first <= to ? Number((to - first) / MINUTE_SECS) + 1 : 0;
  return {
    holes,
    behind,
    first,
    any: holes.count > 0 || scan.stuck !== null || scan.pending !== null || scan.late !== null,
  };
}

function detailOf(t: Warned, scan: RaceScan, now: bigint, stage: string): Record<string, string | number> {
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

/**
 * Another hand's touch is in the book while minutes before it are unread here and not about to be read: holes, a read stuck for
 * five minutes, or a backlog beyond one run's scan (a keeper a minute behind a faster wallet is healthy and says nothing).
 */
function foreignTouch(cake: Warned["cake"], scan: RaceScan, u: ReturnType<typeof unreadOf>, now: bigint) {
  if (cake.infoAt === 0n) return false;
  const before = minuteOf(cake.infoAt);
  if (unreadHoles(scan, before - MINUTE_SECS).count > 0) return true;
  const stuck = scan.stuck !== null && now - scan.stuck.since >= STUCK_ALERT_SECS;
  return u.first < before && (stuck || u.behind > SCAN_MINUTES_PER_RUN);
}

/**
 * The alerts of one run of a race, from its scan's state: after the scan (race-duty.ts) and, apart from it, for every open
 * race every cycle (race-pass.ts `watchRaces`), so a race the pass does not reach is still alerted before its book closes.
 */
export function raceWarn(t: Warned, scan: RaceScan, now: bigint, what: "touch" | "stamp" = "touch", dry = false) {
  const { cakeAt } = t;
  const [close, left] = [t.cake.bookClosesAt, t.cake.bookClosesAt - now];
  const say = (key: string, stage: string, extra: Record<string, string | number> = {}) =>
    t.alert("race_scan_behind", `${cakeAt}:${key}`, { ...detailOf(t, scan, now, stage), what, ...extra });
  const u = unreadOf(t, scan, now);
  if (u.holes.count > 0)
    say(`hole:${close}:${scan.holeEpisode}:${now / REPEAT_SECS}`, "unreadable", {
      why: "the price service holds no update for them",
    });
  if (scan.stuck && now - scan.stuck.since >= STUCK_ALERT_SECS)
    say(`stuck:${scan.stuck.since}:${close}:${(now - scan.stuck.since) / REPEAT_SECS}`, "stuck", {
      ...{ minute: Number(scan.stuck.minute), why: scan.stuck.why },
    });
  // The cap or a 429 pause delays EVERY race, not only the one that got the 429: each is told once it has waited five minutes.
  if (scan.deferred && now - scan.deferred.since >= DEFERRED_ALERT_SECS)
    say(`deferred:${scan.deferred.since}:${close}`, "rate_limited", {
      ...{ since: Number(scan.deferred.since), why: "the keeper's request cap or a pause after a 429 held the scan back" },
    });
  if (scan.pending && (scan.tries.count >= 3 || left <= TOUCH_URGENT_SECS))
    say(`touch:${scan.pending.minute}:${close}`, "touch_unrecorded", { minute: Number(scan.pending.minute) });
  if (scan.late)
    say(`late:${scan.late.minute}`, "touch_refused_late", {
      subject: scan.late.subject,
      minute: Number(scan.late.minute),
      step: "open the contest at stage 1 with the touch's proof",
    });
  if (foreignTouch(t.cake, scan, u, now)) say(`foreign:${close}:${t.cake.infoAt}`, "book_touch_unread");
  const mark = [...CLOSING_MARKS_SECS].reverse().find((m) => left <= m);
  // Within ten minutes of the close any unread minute is said (not by a dry keeper: it records nothing, so it pages nothing
  // for minutes it leaves unread); earlier, a failure or a backlog beyond one run's scan.
  const near = mark !== undefined && mark <= TOUCH_URGENT_SECS && !dry;
  const unread = u.any || u.behind > (near ? 0 : SCAN_MINUTES_PER_RUN) || (near && scan.deferred !== null);
  if (mark !== undefined && unread) say(`closing:${close}:${mark}`, "closing");
}

/** The cycle that finds the book closed: anything unread is said once, with the review's end, before the resolution. */
export function raceClosed(t: Warned, scan: RaceScan, now: bigint) {
  const u = unreadOf(t, scan, now);
  if (u.any || u.behind > 0)
    t.alert("race_scan_behind", `${t.cakeAt}:closed:${t.cake.bookClosesAt}`, {
      ...detailOf(t, scan, now, "closed_incomplete"),
      step: "open the contest at stage 1 with the earliest touch the keeper could not record",
    });
}
