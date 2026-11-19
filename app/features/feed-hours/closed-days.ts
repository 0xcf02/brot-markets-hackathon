/**
 * Purpose: when a windowed price is not updated, as the site knows it (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c):
 *          outside its class's weekday window (the program's own rule, through the SDK), on a US holiday, after an early
 *          close, or past the calendar's last date, where the site fails closed (./calendar.ts). Pure; the opening box
 *          refuses on it (open-campaign/hours-check.ts) and the campaign page flags a deadline on it (./closed-day-note.tsx).
 * Version: 0.1.0
 * Sprint:  45 (lane qw: the calendar)
 *
 * Only where the cluster's build has the windows (the SDK's `CLUSTERS[cluster].feedWindows`, devnet today): the
 * calendar narrows the program's window, and a build with no window has none to narrow [PROP].
 */
import {
  bytesToHex,
  CLUSTERS,
  feedHoursOf,
  insideWindow,
  readsFeed,
  utcDayOf,
  windowOf,
  type Campaign,
  type Cluster,
} from "@brot/sdk/read";

import { CALENDAR, CALENDAR_LAST_DAY, type ClosedHours } from "./calendar";

/** Why a windowed price is not updated at a moment, or why the site cannot say it is. */
export type HoursProblem =
  | { why: "window" }
  | { why: "holiday"; date: string }
  | { why: "earlyClose"; date: string; closesAt: string }
  | { why: "pastCalendar"; last: string };

/** The UTC date (YYYY-MM-DD) of a day number. */
const isoDate = (day: bigint) => new Date(Number(day) * 86_400_000).toISOString().slice(0, 10);
const secondsOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return BigInt(h * 3_600 + m * 60);
};

/** Whether `unix` falls when `hours`' price is updated: inside the window, on no holiday, before an early close. */
export function hoursProblem(hours: ClosedHours, unix: bigint): HoursProblem | null {
  const window = windowOf(hours);
  if (window === null || !insideWindow(window, unix)) return { why: "window" };
  const { day, second } = utcDayOf(unix);
  const date = isoDate(day);
  if (date > CALENDAR_LAST_DAY) return { why: "pastCalendar", last: CALENDAR_LAST_DAY };
  const closure = CALENDAR.find((c) => c.date === date && c.hours === hours);
  if (closure?.kind === "holiday") return { why: "holiday", date };
  if (closure?.closesAt !== undefined && second >= secondsOf(closure.closesAt))
    return { why: "earlyClose", date, closesAt: closure.closesAt };
  return null;
}

/** The windowed class of a price feed on `cluster`, where its build has the windows; `null` otherwise. */
export function windowedHours(cluster: Cluster, kind: number, feedHex: string | null): ClosedHours | null {
  if (!CLUSTERS[cluster].feedWindows || !readsFeed(kind) || feedHex === null) return null;
  const hours = feedHoursOf(cluster, feedHex);
  return hours === "Equities" || hours === "Gold" ? hours : null;
}

/**
 * A price campaign's deadline when its price is not updated (a weekend or night, a holiday, after an early close), for
 * the page's flag: such a campaign was opened past the site (anyone can open through the program), or before the
 * calendar. `null` for any other campaign, and for a deadline past the calendar's last date, which is not known closed.
 */
export function closedDeadlineOf(
  c: Pick<Campaign, "kind" | "feedId" | "deadlineAt">,
  cluster: Cluster,
): { hours: ClosedHours; problem: HoursProblem } | null {
  const hours = windowedHours(cluster, c.kind, bytesToHex(c.feedId));
  if (hours === null) return null;
  const problem = hoursProblem(hours, c.deadlineAt);
  return problem === null || problem.why === "pastCalendar" ? null : { hours, problem };
}
