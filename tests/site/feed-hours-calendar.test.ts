/**
 * Purpose: the site's calendar of US closures (app/features/feed-hours/calendar.ts; QUESTION-FORMATS-SPEC 1.0.2 section
 *          7.10, P-1c) and the box's rule over it held to its sources: Pyth's own schedule for gold and for equities
 *          (./pyth-schedule.ts), evaluated in New York time at every quarter hour of every weekday window from the
 *          calendar's first date to its last, must say "updated" exactly where the box's `hoursProblem` finds no
 *          problem; every entry is one of Pyth's overrides, and Pyth lists none the calendar lacks; equities agree with
 *          the NYSE's own table; a deadline in the margin before an early close is refused; outside the calendar's
 *          dates the box refuses (fail closed), at any size of time, without writing a date it cannot; and the list
 *          must be refreshed 60 days before its last date. Needs no binary, no network.
 *          Filter: `bun test tests/ -t "the site's calendar"`.
 * Version: 0.2.0 (Sprint 45's fix round: the margin (L-2), day numbers and sizes past year 9999 (L-1), the dated
 *          refresh (L-7), the helpers in ./pyth-schedule.ts)
 * Sprint:  45 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { FEED_WINDOWS } from "@brot/sdk/read";

import {
  CALENDAR,
  CALENDAR_FIRST_DAY,
  CALENDAR_LAST_DAY,
  CALENDAR_SOURCES,
} from "../../app/features/feed-hours/calendar";
import { EARLY_CLOSE_MARGIN_SECONDS, hoursProblem, LAST_DAY_NUMBER } from "../../app/features/feed-hours/closed-days";
import { at, dayOf, NYSE, parse, PYTH, pythOpen } from "./pyth-schedule";

const OFF = { why: "offCalendar", first: CALENDAR_FIRST_DAY, last: CALENDAR_LAST_DAY } as const;

describe("the site's calendar", () => {
  test("every quarter hour of every weekday window, first date to last: updated exactly where the box says so", () => {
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

  test("a deadline in the margin before an early close is refused (kind 8's 60 s and five minutes)", () => {
    const m = EARLY_CLOSE_MARGIN_SECONDS;
    expect(m).toBe(360n);
    const close = at("2026-11-27", "18:00:00");
    expect(hoursProblem("Equities", close - m - 1n, m)).toBeNull();
    expect(hoursProblem("Equities", close - m, m)?.why).toBe("earlyClose");
    expect(hoursProblem("Gold", at("2026-11-26", "19:23:59"), m)).toBeNull();
    expect(hoursProblem("Gold", at("2026-11-26", "19:24:00"), m)?.why).toBe("earlyClose");
    // An ordinary day has no margin of its own: the window's end is the program's.
    expect(hoursProblem("Gold", at("2026-11-25", "19:59:59"), m)).toBeNull();
  });

  test("outside the calendar's dates the box refuses, at any size, writing no date it cannot", () => {
    for (const hours of ["Gold", "Equities"] as const) {
      expect(hoursProblem(hours, at("2027-07-06", "15:00:00"))).toEqual(OFF);
      expect(hoursProblem(hours, at("2028-01-04", "15:00:00"))).toEqual(OFF);
      expect(hoursProblem(hours, at("2027-07-10", "15:00:00"))).toEqual({ why: "window" }); // a Saturday
      // Monday 10000-01-03 17:00 UTC (12 digits, as /open's prefill takes it): past the list, not a string compare.
      expect(hoursProblem(hours, 253_402_534_800n)).toEqual(OFF);
      // 9e12 s, past what a JavaScript date can name: refused, never thrown.
      expect(() => hoursProblem(hours, 9_000_000_000_000n)).not.toThrow();
      expect(hoursProblem(hours, 9_000_000_000_000n)).not.toBeNull();
      expect(hoursProblem(hours, -9_000_000_000_000n)).not.toBeNull();
    }
    expect(hoursProblem("Gold", at("2027-07-05", "18:29:59"))).toBeNull();
    expect(hoursProblem("Equities", at("2027-07-05", "15:00:00"))).toEqual({ why: "holiday", date: "2027-07-05" });
    expect(LAST_DAY_NUMBER).toBe(BigInt(Date.parse(`${CALENDAR_LAST_DAY}T00:00:00Z`) / 86_400_000));
  });

  test("the list is refreshed in time: this fails 60 days before its last date", () => {
    const deadline = Date.parse(`${CALENDAR_LAST_DAY}T00:00:00Z`) - 60 * 86_400_000;
    const days = Math.floor((deadline - Date.now()) / 86_400_000);
    expect([`refresh the calendar (app/features/feed-hours/calendar.ts) within ${days} days`, days > 0]).toEqual([
      `refresh the calendar (app/features/feed-hours/calendar.ts) within ${days} days`,
      true,
    ]);
  });
});
