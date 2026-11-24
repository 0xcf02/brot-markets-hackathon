/**
 * Purpose: when a windowed price may not be updated, as the site knows it (QUESTION-FORMATS-SPEC 1.0.2 section 7.10,
 *          P-1c). For the opening box: outside its class's weekday window (the program's own rule, through the SDK's
 *          windows), on a US exchange holiday, after an early close (a deadline also in the margin before one), or
 *          outside the calendar's dates, where the box fails closed (./calendar.ts). For the campaign page's flag: only
 *          time known to be closed (a listed holiday, a listed early close until its evening reopen, less the same
 *          margin, and the weekly spans closed in every season), or "cannot tell" outside the calendar's dates; never a
 *          weekday time that is merely outside Brot's window. Pure; on every cluster [Sprint 45's fix round, M-2].
 * Version: 0.3.0 (Sprint 46: the every-season spans gold's Friday evening and the equities' weekday edges; the margin
 *          confirmed, FD 2026-11-24; 0.2.0, Sprint 45's fix round: day numbers before any date is written (L-1), the
 *          early-close margin (L-2), every cluster (M-2), the flag's known-closed rule and its "cannot tell")
 * Sprint:  45 (lane qw: the calendar); 46
 */
import {
  bytesToHex,
  FEED_WINDOWS,
  feedHoursOf,
  insideWindow,
  Outcome,
  readsFeed,
  utcDayOf,
  weekdayOf,
  type Campaign,
  type Cluster,
} from "@brot/sdk/read";

import { CALENDAR, CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY, type ClosedHours, type Closure } from "./calendar";

/**
 * [FD 2026-11-24: "ok para os textos noos no site e a margem de 6 min"] A deadline this close before an early close is
 * refused too, and flagged: kind 8's measuring gap (`CLOSE_MAX_GAP_SECONDS`, 60 s) plus five minutes, so the last price
 * before the close is not the only one left.
 */
export const EARLY_CLOSE_MARGIN_SECONDS = 360n;

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => BigInt(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
/** The calendar's first and last UTC day numbers: every check compares these before it writes a date. */
export const FIRST_DAY_NUMBER = dayNumber(CALENDAR_FIRST_DAY);
export const LAST_DAY_NUMBER = dayNumber(CALENDAR_LAST_DAY);
const inCalendar = (day: bigint) => day >= FIRST_DAY_NUMBER && day <= LAST_DAY_NUMBER;
/** A day number as YYYY-MM-DD; only ever called on a day inside the calendar. */
const isoDate = (day: bigint) => new Date(Number(day) * DAY_MS).toISOString().slice(0, 10);
const secondsOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return BigInt(h * 3_600 + m * 60);
};

/** Why the box refuses a moment for a windowed price, or why it cannot say it is updated. */
export type HoursProblem =
  | { why: "window" }
  | { why: "holiday"; date: string }
  | { why: "earlyClose"; date: string; closesAt: string }
  | { why: "offCalendar"; first: string; last: string };

const OFF: HoursProblem = { why: "offCalendar", first: CALENDAR_FIRST_DAY, last: CALENDAR_LAST_DAY };

/** The calendar's closure of `hours` on `day` (inside the calendar), if any. */
function closureOn(hours: ClosedHours, day: bigint): { date: string; closure: Closure | undefined } {
  const date = isoDate(day);
  return { date, closure: CALENDAR.find((c) => c.date === date && c.hours === hours) };
}

/**
 * The box's rule at `unix`: inside the window, on no holiday, and `margin` seconds or more before an early close (a
 * deadline passes `EARLY_CLOSE_MARGIN_SECONDS`, an opening none); outside the calendar's dates it cannot tell.
 */
export function hoursProblem(hours: ClosedHours, unix: bigint, margin = 0n): HoursProblem | null {
  if (!insideWindow(FEED_WINDOWS[hours], unix)) return { why: "window" };
  const { day, second } = utcDayOf(unix);
  if (!inCalendar(day)) return OFF;
  const { date, closure } = closureOn(hours, day);
  if (closure?.kind === "holiday") return { why: "holiday", date };
  if (closure?.closesAt !== undefined && second + margin >= secondsOf(closure.closesAt))
    return { why: "earlyClose", date, closesAt: closure.closesAt };
  return null;
}

/**
 * The windowed class of a price campaign's feed on `cluster`'s lists (kinds 0 and 8 on a feed classed Gold or
 * Equities), on every cluster: the founders' P-1c is the site's rule wherever it runs; only the program's own refusal
 * is the devnet build's (the SDK's `requireFeedWindow`).
 */
export function windowedHours(cluster: Cluster, kind: number, feedHex: string | null): ClosedHours | null {
  if (!readsFeed(kind) || feedHex === null) return null;
  const hours = feedHoursOf(cluster, feedHex);
  return hours === "Equities" || hours === "Gold" ? hours : null;
}

/** Monday to Friday, a span on each (Sprint 46: the equities' every-season edges of each session). */
const WEEKDAYS = (from: number, to: number) => [0, 1, 2, 3, 4].map((d) => [d, from, to] as const);

/**
 * The weekly spans Pyth's published schedules close in every season, as [weekday (Monday 0), from, to) in seconds of
 * the UTC day, New York at UTC−4 in summer and UTC−5 in winter: for gold, Friday from 22:00 UTC (its week ends at 17:00
 * New York time, 21:00 or 22:00 UTC), Saturday, and Sunday before 22:00 UTC (it opens at 18:00 New York time, 22:00 or
 * 23:00 UTC); for equities, every weekday before 13:30 UTC and from 21:00 UTC (the session runs 09:30 to 16:00 New York
 * time, 13:30 to 20:00 UTC in summer and 14:30 to 21:00 in winter), Saturday and Sunday. Sprint 46 added Friday's
 * evening and the weekday edges, Sprint 45's open item once the flag is drawn. tests/site/feed-hours-flag.test.ts holds
 * every quarter hour of each to Pyth's schedules over the calendar's dates, both seasons.
 */
export const WEEKLY_CLOSED: Readonly<Record<ClosedHours, readonly (readonly [number, number, number])[]>> = {
  Gold: [
    [4, 79_200, 86_400],
    [5, 0, 86_400],
    [6, 0, 79_200],
  ],
  Equities: [...WEEKDAYS(0, 48_600), ...WEEKDAYS(75_600, 86_400), [5, 0, 86_400], [6, 0, 86_400]],
};

/** Time known to be closed, for the page's flag; or `cannotTell` outside the calendar's dates. */
export type KnownClosed =
  | { why: "weekly" }
  | { why: "holiday"; date: string }
  | { why: "earlyClose"; date: string; closesAt: string }
  | { why: "cannotTell"; first: string; last: string };

/** Whether `hours`' price is known not to be updated at `unix` (an early close's margin counted as closed). */
export function knownClosed(hours: ClosedHours, unix: bigint): KnownClosed | null {
  const { day, second } = utcDayOf(unix);
  if (!inCalendar(day)) return { why: "cannotTell", first: CALENDAR_FIRST_DAY, last: CALENDAR_LAST_DAY };
  // A listed holiday is named on its whole day, before the weekly spans that also cover parts of it (Sprint 46).
  const { date, closure } = closureOn(hours, day);
  if (closure?.kind === "holiday") return { why: "holiday", date };
  const weekday = weekdayOf(day);
  const s = Number(second);
  if (WEEKLY_CLOSED[hours].some(([d, from, to]) => d === weekday && from <= s && s < to)) return { why: "weekly" };
  if (closure?.closesAt === undefined) return null;
  const from = secondsOf(closure.closesAt) - EARLY_CLOSE_MARGIN_SECONDS;
  const to = closure.reopensAt === undefined ? 86_400n : secondsOf(closure.reopensAt);
  return second >= from && second < to ? { why: "earlyClose", date, closesAt: closure.closesAt } : null;
}

/**
 * The page's flag on a price campaign whose deadline is known closed, or cannot be told; `null` for any other
 * campaign, and once the outcome is recorded (the flag warns those still deciding whether to join).
 */
export function closedDeadlineOf(
  c: Pick<Campaign, "kind" | "feedId" | "deadlineAt" | "outcome">,
  cluster: Cluster,
): { hours: ClosedHours; closed: KnownClosed } | null {
  if (c.outcome !== Outcome.Unresolved) return null;
  const hours = windowedHours(cluster, c.kind, bytesToHex(c.feedId));
  if (hours === null) return null;
  const closed = knownClosed(hours, c.deadlineAt);
  return closed === null ? null : { hours, closed };
}
