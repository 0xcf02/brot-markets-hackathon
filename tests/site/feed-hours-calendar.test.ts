/**
 * Purpose: the site's calendar of US closures (app/features/feed-hours/calendar.ts; QUESTION-FORMATS-SPEC 1.0.2 section
 *          7.10, P-1c) held to its sources: Pyth's own schedule for gold and for equities, read 2026-11-19 and kept here
 *          verbatim, evaluated in New York time at every quarter hour of every weekday window from the calendar's first
 *          date to its last, must say "updated" exactly where the site's `hoursProblem` finds no problem; every entry is
 *          one of Pyth's overrides, and Pyth lists none the calendar lacks; equities agree with the NYSE's own table; past
 *          the last date the site refuses (fail closed); 27/11/2026's early closes as the brief names them. Needs no
 *          binary, no network. Filter: `bun test tests/ -t "the site's calendar"`.
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { FEED_WINDOWS } from "@brot/sdk/read";

import {
  CALENDAR,
  CALENDAR_FIRST_DAY,
  CALENDAR_LAST_DAY,
  CALENDAR_SOURCES,
  type ClosedHours,
} from "../../app/features/feed-hours/calendar";
import { hoursProblem } from "../../app/features/feed-hours/closed-days";

/** Each feed's `schedule` in Pyth's Benchmarks metadata, verbatim, read 2026-11-19 (CALENDAR_SOURCES). */
const PYTH: Record<ClosedHours, string> = {
  Gold: "America/New_York;0000-1700&1800-2400,0000-1700&1800-2400,0000-1700&1800-2400,0000-1700&1800-2400,0000-1700,C,1800-2400;0907/0000-1430&1800-2400,1126/0000-1430&1800-2400,1127/0000-1445,1224/0000-1345,1225/C,1231/0000-1700,0101/C,0118/0000-1430&1800-2400,0215/0000-1430&1800-2400,0325/0000-1700,0326/C,0531/0000-1430&1800-2400,0618/0000-1300,0705/0000-1430&1800-2400",
  Equities:
    "America/New_York;0930-1600,0930-1600,0930-1600,0930-1600,0930-1600,C,C;0907/C,1126/C,1127/0930-1300,1224/0930-1300,1225/C,0101/C,0118/C,0215/C,0326/C,0531/C,0618/C,0705/C",
};

/** The NYSE's table (CALENDAR_SOURCES.nyse, read 2026-11-19) between the calendar's dates: holidays, 13:00 closes. */
const NYSE = {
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

type Parsed = { weekly: string[]; overrides: Map<string, string>; order: string[] };

/** A schedule's weekly days (Monday first) and its overrides by date, the year rolling from 2026 when MMDD goes back. */
function parse(schedule: string): Parsed {
  const [zone, weekly, holidays] = schedule.split(";");
  expect(zone).toBe("America/New_York");
  const overrides = new Map<string, string>();
  const order: string[] = [];
  let [year, last] = [2026, 0];
  for (const item of holidays.split(",")) {
    const [mmdd, spec] = item.split("/");
    if (Number(mmdd) < last) year += 1;
    last = Number(mmdd);
    const date = `${year}-${mmdd.slice(0, 2)}-${mmdd.slice(2)}`;
    overrides.set(date, spec);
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
function pythOpen(p: Parsed, unix: bigint): boolean {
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

const dayOf = (iso: string) => BigInt(Date.parse(`${iso}T00:00:00Z`) / 1000);
const at = (iso: string, hhmmss: string) => BigInt(Date.parse(`${iso}T${hhmmss}Z`) / 1000);

describe("the site's calendar", () => {
  test("every quarter hour of every weekday window, first date to last: updated exactly where the site says so", () => {
    for (const hours of ["Gold", "Equities"] as const) {
      const p = parse(PYTH[hours]);
      const window = FEED_WINDOWS[hours];
      let checked = 0;
      for (let day = dayOf(CALENDAR_FIRST_DAY); day <= dayOf(CALENDAR_LAST_DAY); day += 86_400n) {
        const weekday = new Date(Number(day) * 1000).getUTCDay();
        if (weekday === 0 || weekday === 6) continue;
        for (let s = window.start; s < window.end; s += 900) {
          const t = day + BigInt(s);
          expect([hours, Number(t), hoursProblem(hours, t) === null]).toEqual([hours, Number(t), pythOpen(p, t)]);
          checked += 1;
        }
      }
      expect(checked).toBeGreaterThan(4_000);
    }
  });

  test("each entry is one of Pyth's overrides, on its date, and Pyth lists none the calendar lacks", () => {
    for (const hours of ["Gold", "Equities"] as const) {
      const p = parse(PYTH[hours]);
      const mine = CALENDAR.filter((c) => c.hours === hours);
      expect(mine.map((c) => c.pyth)).toEqual(p.order);
      for (const c of mine) {
        expect([c.date, p.overrides.get(c.date)]).toEqual([c.date, c.pyth.split("/")[1]]);
        expect(c.kind).toBe(c.pyth.endsWith("/C") ? "holiday" : "earlyClose");
        expect(c.sources[0]).toBe(hours === "Gold" ? CALENDAR_SOURCES.pythGold : CALENDAR_SOURCES.pythEquities);
      }
    }
    expect([CALENDAR[0].date, CALENDAR.at(-1)!.date]).toEqual([CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY]);
  });

  test("equities agree with the NYSE's own table", () => {
    const equities = CALENDAR.filter((c) => c.hours === "Equities");
    expect(equities.filter((c) => c.kind === "holiday").map((c) => c.date)).toEqual(NYSE.holidays);
    const early = equities.filter((c) => c.kind === "earlyClose");
    expect(early.map((c) => c.date)).toEqual(NYSE.earlyCloses);
    // 13:00 Eastern on both days, in EST: 18:00 UTC.
    expect(early.map((c) => c.closesAt)).toEqual(["18:00", "18:00"]);
    for (const c of equities) expect(c.sources).toEqual([CALENDAR_SOURCES.pythEquities, CALENDAR_SOURCES.nyse]);
  });

  test("27/11/2026: equities stop at 18:00 UTC, gold at 19:45 UTC; Thanksgiving and Christmas", () => {
    expect(hoursProblem("Equities", at("2026-11-27", "17:59:59"))).toBeNull();
    expect(hoursProblem("Equities", at("2026-11-27", "18:00:00"))).toEqual({
      why: "earlyClose",
      date: "2026-11-27",
      closesAt: "18:00",
    });
    expect(hoursProblem("Gold", at("2026-11-27", "19:44:59"))).toBeNull();
    expect(hoursProblem("Gold", at("2026-11-27", "19:45:00"))).toEqual({
      why: "earlyClose",
      date: "2026-11-27",
      closesAt: "19:45",
    });
    expect(hoursProblem("Equities", at("2026-11-26", "15:00:00"))).toEqual({ why: "holiday", date: "2026-11-26" });
    expect(hoursProblem("Gold", at("2026-11-26", "19:29:59"))).toBeNull();
    expect(hoursProblem("Gold", at("2026-12-25", "10:00:00"))).toEqual({ why: "holiday", date: "2026-12-25" });
    // Gold's 22:00 and 21:00 closes fall after its window: no change inside it, the window's own end still refuses.
    expect(hoursProblem("Gold", at("2026-12-31", "19:59:59"))).toBeNull();
    expect(hoursProblem("Gold", at("2026-12-31", "20:00:00"))).toEqual({ why: "window" });
  });

  test("past the last date the site refuses (fail closed); the window refuses first", () => {
    for (const hours of ["Gold", "Equities"] as const) {
      expect(hoursProblem(hours, at("2027-07-06", "15:00:00"))).toEqual({ why: "pastCalendar", last: "2027-07-05" });
      expect(hoursProblem(hours, at("2028-01-04", "15:00:00"))).toEqual({ why: "pastCalendar", last: "2027-07-05" });
      expect(hoursProblem(hours, at("2027-07-10", "15:00:00"))).toEqual({ why: "window" }); // a Saturday
    }
    expect(hoursProblem("Gold", at("2027-07-05", "18:29:59"))).toBeNull();
    expect(hoursProblem("Equities", at("2027-07-05", "15:00:00"))).toEqual({ why: "holiday", date: "2027-07-05" });
  });
});
