/**
 * Purpose: when a windowed price may not be updated, as the site knows it (QUESTION-FORMATS-SPEC 1.0.2 section 7.10,
 *          P-1c). For the opening box: outside its class's weekday window (the program's own rule, through the SDK's
 *          windows), on a US exchange holiday, after an early close (a deadline also in the margin before one), or
 *          outside the calendar's dates, where the box fails closed (./calendar.ts). For the campaign page's flag: only
 *          time known to be closed, read in New York time as Pyth's schedule reads it (./ny-hours.ts): its weekly
 *          schedule, a listed holiday, a listed early close less the same margin; "cannot tell" outside the calendar's
 *          dates for a time the weekly schedule has open; never a weekday time that is merely outside Brot's window.
 *          Pure; on every cluster [Sprint 45's fix round, M-2].
 * Version: 0.4.0 (Sprint 46's fix round: the flag in New York time, the weekly schedule before "cannot tell"; 0.3.0,
 *          Sprint 46: the every-season spans; the margin confirmed, FD 2026-11-24; 0.2.0, Sprint 45's fix round: day
 *          numbers before any date is written (L-1), the early-close margin (L-2), every cluster (M-2))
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
  type Campaign,
  type Cluster,
} from "@brot/sdk/read";

import { CALENDAR, CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY, type ClosedHours, type Closure } from "./calendar";
import { newYorkOf, openAt, PYTH_WEEKLY, secondsToClose } from "./ny-hours";

/**
 * [FD 2026-11-24: the new site words and the 6 min margin approved] A deadline this close before an early close is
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

/** Time known to be closed, for the page's flag; or `cannotTell` outside the calendar's dates. */
export type KnownClosed =
  | { why: "weekly" }
  | { why: "holiday"; date: string }
  | { why: "earlyClose"; date: string; closesAt: string }
  | { why: "cannotTell"; first: string; last: string };

const CANNOT_TELL = { why: "cannotTell", first: CALENDAR_FIRST_DAY, last: CALENDAR_LAST_DAY } as const;

/**
 * Whether `hours`' price is known not to be updated at `unix`, read as Pyth's schedule reads it, in New York time
 * (Sprint 46's fix round, red team M3 and L4): the weekly schedule closed, every season's daylight saving and gold's
 * daily break included, wherever the date is; on a New York date of the calendar, its holiday (the whole day) or its
 * early close (Pyth's override, from `EARLY_CLOSE_MARGIN_SECONDS` before its close); outside the calendar's dates, a
 * time the weekly schedule has open cannot be told (an unlisted holiday may close it).
 */
export function knownClosed(hours: ClosedHours, unix: bigint): KnownClosed | null {
  const ny = newYorkOf(unix);
  if (ny === null) return CANNOT_TELL;
  const weeklyOpen = openAt(PYTH_WEEKLY[hours][ny.weekday], ny.second);
  const listed = ny.date.length === 10 && ny.date >= CALENDAR_FIRST_DAY && ny.date <= CALENDAR_LAST_DAY;
  if (!listed) return weeklyOpen ? CANNOT_TELL : { why: "weekly" };
  const closure = CALENDAR.find((c) => c.hours === hours && c.date === ny.date);
  if (closure?.kind === "holiday") return { why: "holiday", date: closure.date };
  if (closure?.closesAt !== undefined) {
    const spec = closure.pyth.slice(closure.pyth.indexOf("/") + 1);
    const left = secondsToClose(spec, ny.second);
    const early = !openAt(spec, ny.second) || (left !== null && left <= Number(EARLY_CLOSE_MARGIN_SECONDS));
    return early ? { why: "earlyClose", date: closure.date, closesAt: closure.closesAt } : null;
  }
  return weeklyOpen ? null : { why: "weekly" };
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
