/**
 * Purpose: Pyth's published schedules for the two windowed price classes, as the calendar's tests read them (Sprint 45,
 *          lane qw): each feed's `schedule` in Pyth's Benchmarks metadata, verbatim, read 2026-11-19 (the calendar's
 *          sources), parsed (`TZ;<weekly Monday first>;<MMDD/hours>`, the year rolling from 2026 when MMDD goes back)
 *          and evaluated at a moment in New York time with Intl; and the NYSE's own table between the calendar's dates.
 *          No network.
 * Version: 0.1.0 (Sprint 45's fix round: out of feed-hours-calendar.test.ts, shared with feed-hours-flag.test.ts)
 * Sprint:  45 (lane qw)
 */
import { expect } from "bun:test";

import type { ClosedHours } from "../../app/features/feed-hours/calendar";

/** Each feed's `schedule` in Pyth's Benchmarks metadata, verbatim, read 2026-11-19 (CALENDAR_SOURCES). */
export const PYTH: Record<ClosedHours, string> = {
  Gold: "America/New_York;0000-1700&1800-2400,0000-1700&1800-2400,0000-1700&1800-2400,0000-1700&1800-2400,0000-1700,C,1800-2400;0907/0000-1430&1800-2400,1126/0000-1430&1800-2400,1127/0000-1445,1224/0000-1345,1225/C,1231/0000-1700,0101/C,0118/0000-1430&1800-2400,0215/0000-1430&1800-2400,0325/0000-1700,0326/C,0531/0000-1430&1800-2400,0618/0000-1300,0705/0000-1430&1800-2400",
  Equities:
    "America/New_York;0930-1600,0930-1600,0930-1600,0930-1600,0930-1600,C,C;0907/C,1126/C,1127/0930-1300,1224/0930-1300,1225/C,0101/C,0118/C,0215/C,0326/C,0531/C,0618/C,0705/C",
};

/** The NYSE's table (CALENDAR_SOURCES.nyse, read 2026-11-19) between the calendar's dates: holidays, 13:00 closes. */
export const NYSE = {
  holidays: [
    "2026-09-07",
    "2026-11-26",
    "2026-12-25",
    "2027-01-01",
    "2027-01-18",
    "2027-02-15",
    "2027-03-26",
    "2027-05-31",
    "2027-06-18",
    "2027-07-05",
  ],
  earlyCloses: ["2026-11-27", "2026-12-24"],
};

export type Parsed = { weekly: string[]; overrides: Map<string, string>; order: string[] };

/** A schedule's weekly days (Monday first) and its overrides by date, the year rolling from 2026 when MMDD goes back. */
export function parse(schedule: string): Parsed {
  const [zone, weekly, holidays] = schedule.split(";");
  expect(zone).toBe("America/New_York");
  const overrides = new Map<string, string>();
  const order: string[] = [];
  let [year, last] = [2026, 0];
  for (const item of holidays.split(",")) {
    const [mmdd, spec] = item.split("/");
    if (Number(mmdd) < last) year += 1;
    last = Number(mmdd);
    overrides.set(`${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2)}`, spec);
    order.push(item);
  }
  return { weekly: weekly.split(","), overrides, order };
}

const NY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
});
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Whether Pyth's schedule has the price updated at `unix` (seconds), read in New York time. */
export function pythOpen(p: Parsed, unix: bigint): boolean {
  const parts = Object.fromEntries(NY.formatToParts(new Date(Number(unix) * 1000)).map((x) => [x.type, x.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const spec = p.overrides.get(date) ?? p.weekly[DAYS.indexOf(parts.weekday)];
  if (spec === "C") return false;
  if (spec === "O") return true;
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  return spec.split("&").some((range) => {
    const [from, to] = range.split("-").map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(2)));
    return from <= minute && minute < to;
  });
}

/** A UTC day's first second, and a moment of it. */
export const dayOf = (iso: string) => BigInt(Date.parse(`${iso}T00:00:00Z`) / 1000);
export const at = (iso: string, hhmmss: string) => BigInt(Date.parse(`${iso}T${hhmmss}Z`) / 1000);
