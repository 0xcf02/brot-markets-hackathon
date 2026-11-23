/**
 * Purpose: the team panel's check of the house opener's schedule against Brot's hours for gold and stocks
 *          (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c; Sprint 45's fix round, coordinator 8): the SDK's schema
 *          already holds each gold or stock item to its weekday window, every week at the same time; this adds the
 *          site's calendar, which only the site knows. Each windowed item's openings from now through the calendar's
 *          last date are checked as the creation box checks one (feed-hours/closed-days.ts: a US exchange holiday,
 *          an early close, a deadline in the margin before one), and the first problem is named, so the panel refuses
 *          to save the schedule. An opening due past the list's last date is the keeper's to check (lane qs); once that
 *          date has passed, the panel refuses every gold or stock item until the calendar is refreshed.
 * Version: 0.1.0
 * Sprint:  45 (lane qw's fix round)
 */
import { ReaderKind, type Cluster } from "@brot/sdk/read";
import type { HouseSchedule } from "@brot/sdk/schemas";

import { CALENDAR_LAST_DAY } from "../../feed-hours/calendar";
import { EARLY_CLOSE_MARGIN_SECONDS, hoursProblem, LAST_DAY_NUMBER, windowedHours } from "../../feed-hours/closed-days";

/** The most openings of one item the check walks (a daily item over the calendar's months stays far below it). */
const MAX_OPENINGS = 2_000;
const DAY = 86_400;

/** The first calendar problem of each windowed item, as "name: why" lines; none when every opening checked is clear. */
export function houseHoursProblems(schedule: HouseSchedule, now: number, cluster: Cluster): string[] {
  const out: string[] = [];
  const lastDayEnd = (Number(LAST_DAY_NUMBER) + 1) * DAY;
  for (const i of schedule.items) {
    const hours = windowedHours(cluster, ReaderKind[i.kind as keyof typeof ReaderKind], i.feed_id ?? null);
    if (hours === null) continue;
    // Past the list the panel cannot check anything: it refuses until the calendar is refreshed (fail closed).
    if (now >= lastDayEnd) {
      out.push(`${i.name}: the site's list of US exchange holidays ended ${CALENDAR_LAST_DAY}; refresh it first`);
      continue;
    }
    let start =
      now < i.start_at ? i.start_at : i.start_at + (Math.floor((now - i.start_at) / i.every_secs) + 1) * i.every_secs;
    // Each opening whose deadline the list still covers; later ones are the keeper's to check (lane qs).
    for (let n = 0; n < MAX_OPENINGS && start + i.duration_secs < lastDayEnd; n++, start += i.every_secs) {
      const deadline = start + i.duration_secs;
      const opening = hoursProblem(hours, BigInt(start));
      const due = hoursProblem(hours, BigInt(deadline), EARLY_CLOSE_MARGIN_SECONDS);
      const problem = opening ?? due;
      if (problem === null) continue;
      out.push(
        `${i.name}: its ${opening ? "opening" : "deadline"} at ${utc(opening ? start : deadline)} falls ${describe(problem.why)}`,
      );
      break;
    }
  }
  return out;
}

/** A moment as "YYYY-MM-DD HH:MM UTC", or its seconds when no date can name it (past year 275,760). */
const utc = (secs: number) =>
  Math.abs(secs) < 8.64e12 ? `${new Date(secs * 1_000).toISOString().slice(0, 16).replace("T", " ")} UTC` : `${secs} s`;

const describe = (why: NonNullable<ReturnType<typeof hoursProblem>>["why"]): string =>
  ({
    window: "outside the weekday hours Brot accepts",
    holiday: "on a US exchange holiday",
    earlyClose: "after an early close, or in the margin before it",
    offCalendar: "past the site's list of US exchange holidays",
  })[why];
