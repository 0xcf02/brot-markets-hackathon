/**
 * Purpose: the campaign page's flag rule (app/features/feed-hours/closed-days.ts, `knownClosed` and `closedDeadlineOf`;
 *          QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c) held to Pyth's published schedules (./pyth-schedule.ts): every
 *          quarter hour of every UTC day from the calendar's first date to its last that the rule calls closed is closed
 *          in Pyth's schedule (an early close's margin aside, which is open by design), so the flag never fires on a
 *          time the price is updated, a weekday outside Brot's hours included (privacy 2); the weekly spans it uses;
 *          "cannot tell" outside the dates, at any size; nothing once the outcome is recorded; on every cluster (M-2).
 *          Needs no binary, no network. Filter: `bun test tests/ -t "the page's flag rule"`.
 * Version: 0.2.0 (Sprint 46: gold's Friday evening and the equities' weekday edges, Sprint 45's open item)
 * Sprint:  45 (lane qw's fix round: red team M-1, M-2, L-7; privacy 2); 46
 */
import { describe, expect, test } from "bun:test";

import { hexToBytes, Outcome, ReaderKind, type Campaign } from "@brot/sdk/read";

import { CALENDAR, CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY } from "../../app/features/feed-hours/calendar";
import {
  closedDeadlineOf,
  EARLY_CLOSE_MARGIN_SECONDS,
  knownClosed,
  WEEKLY_CLOSED,
} from "../../app/features/feed-hours/closed-days";
import { at, dayOf, parse, PYTH, pythOpen } from "./pyth-schedule";

const GOLD = hexToBytes("765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2");
const BTC = hexToBytes("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43");
const GLXY = hexToBytes("67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa");
const CANNOT = { why: "cannotTell", first: CALENDAR_FIRST_DAY, last: CALENDAR_LAST_DAY } as const;

/** Whether `t` lies in an early close's margin on its UTC date: before the close, so still updated, flagged on purpose. */
function inMargin(hours: "Gold" | "Equities", t: bigint): boolean {
  const date = new Date(Number(t) * 1000).toISOString().slice(0, 10);
  const c = CALENDAR.find((x) => x.hours === hours && x.date === date && x.closesAt !== undefined);
  return (
    c !== undefined &&
    t < at(date, `${c.closesAt}:00`) &&
    t >= at(date, `${c.closesAt}:00`) - EARLY_CLOSE_MARGIN_SECONDS
  );
}

const campaign = (feedId: Uint8Array, deadlineAt: bigint, over: Partial<Campaign> = {}) =>
  ({ kind: ReaderKind.PriceTouch, feedId, deadlineAt, outcome: Outcome.Unresolved, ...over }) as Pick<
    Campaign,
    "kind" | "feedId" | "deadlineAt" | "outcome"
  >;

describe("the page's flag rule", () => {
  test("every quarter hour it calls closed, first date to last, is closed in Pyth's schedule", () => {
    for (const hours of ["Gold", "Equities"] as const) {
      const p = parse(PYTH[hours]);
      let flagged = 0;
      for (let day = dayOf(CALENDAR_FIRST_DAY); day <= dayOf(CALENDAR_LAST_DAY); day += 86_400n) {
        for (let s = 0n; s < 86_400n; s += 900n) {
          const t = day + s;
          const closed = knownClosed(hours, t);
          if (closed === null) continue;
          flagged += 1;
          expect([hours, Number(t), closed.why, pythOpen(p, t) && !inMargin(hours, t)]).toEqual([
            hours,
            Number(t),
            closed.why,
            false,
          ]);
        }
      }
      expect(flagged).toBeGreaterThan(5_000);
    }
  });

  test("the weekly spans: Saturday for both, Sunday for equities, Sunday before 22:00 UTC for gold", () => {
    const weekdays = (from: number, to: number) => [0, 1, 2, 3, 4].map((d) => [d, from, to] as const);
    expect(WEEKLY_CLOSED).toEqual({
      Gold: [
        [4, 79_200, 86_400],
        [5, 0, 86_400],
        [6, 0, 79_200],
      ],
      Equities: [...weekdays(0, 48_600), ...weekdays(75_600, 86_400), [5, 0, 86_400], [6, 0, 86_400]],
    });
    // Saturday 2026-11-21, Sunday 2026-11-22 (winter) and Sunday 2027-06-06 (summer: gold opens at 22:00 UTC).
    expect(knownClosed("Gold", at("2026-11-21", "12:00:00"))).toEqual({ why: "weekly" });
    expect(knownClosed("Gold", at("2026-11-22", "21:59:59"))).toEqual({ why: "weekly" });
    expect(knownClosed("Gold", at("2027-06-06", "22:00:00"))).toBeNull();
    expect(pythOpen(parse(PYTH.Gold), at("2027-06-06", "22:00:00"))).toBe(true);
    expect(knownClosed("Equities", at("2026-11-22", "23:59:59"))).toEqual({ why: "weekly" });
    // Never a weekday time that is only outside Brot's window: gold is updated at 21:00 UTC on a Tuesday.
    expect(knownClosed("Gold", at("2026-11-24", "21:00:00"))).toBeNull();
    expect(pythOpen(parse(PYTH.Gold), at("2026-11-24", "21:00:00"))).toBe(true);
    expect(knownClosed("Equities", at("2026-11-24", "20:30:00"))).toBeNull();
  });

  test("Sprint 46: gold's Friday from 22:00 UTC and the equities' weekday edges, closed in both seasons", () => {
    const gold = parse(PYTH.Gold);
    const equities = parse(PYTH.Equities);
    // Fridays 2026-12-04 (winter) and 2027-06-11 (summer): gold's week ends at 22:00 or 21:00 UTC.
    for (const day of ["2026-12-04", "2027-06-11"]) {
      expect(knownClosed("Gold", at(day, "22:00:00"))).toEqual({ why: "weekly" });
      expect(pythOpen(gold, at(day, "22:00:00"))).toBe(false);
    }
    expect(knownClosed("Gold", at("2026-12-04", "21:59:59"))).toBeNull();
    expect(pythOpen(gold, at("2026-12-04", "21:30:00"))).toBe(true);
    // Weekdays 2026-12-02 (winter: 14:30 to 21:00 UTC) and 2027-06-09 (summer: 13:30 to 20:00 UTC).
    for (const day of ["2026-12-02", "2027-06-09"]) {
      for (const t of ["13:29:59", "21:00:00", "23:59:59", "00:00:00"]) {
        expect([day, t, knownClosed("Equities", at(day, t))]).toEqual([day, t, { why: "weekly" }]);
        expect([day, t, pythOpen(equities, at(day, t))]).toEqual([day, t, false]);
      }
    }
    // Not in every season: 13:30 opens in summer, 20:30 is open in winter.
    expect(knownClosed("Equities", at("2026-12-02", "13:30:00"))).toBeNull();
    expect(pythOpen(equities, at("2027-06-09", "13:30:00"))).toBe(true);
    expect(knownClosed("Equities", at("2026-12-02", "20:59:59"))).toBeNull();
    expect(pythOpen(equities, at("2026-12-02", "20:30:00"))).toBe(true);
  });

  test("a listed holiday's whole UTC day, and an early close from its margin to its evening reopen", () => {
    expect(knownClosed("Gold", at("2026-12-25", "00:00:00"))).toEqual({ why: "holiday", date: "2026-12-25" });
    expect(knownClosed("Equities", at("2027-03-26", "23:59:59"))).toEqual({ why: "holiday", date: "2027-03-26" });
    const early = { why: "earlyClose", date: "2026-11-26", closesAt: "19:30" } as const;
    expect(knownClosed("Gold", at("2026-11-26", "19:23:59"))).toBeNull();
    expect(knownClosed("Gold", at("2026-11-26", "19:24:00"))).toEqual(early);
    expect(knownClosed("Gold", at("2026-11-26", "22:59:59"))).toEqual(early);
    expect(knownClosed("Gold", at("2026-11-26", "23:00:00"))).toBeNull();
    // 2026-11-27, a Friday: the early close from 17:54 UTC; from 21:00 the weekday's every-season edge says it first.
    expect(knownClosed("Equities", at("2026-11-27", "20:30:00"))?.why).toBe("earlyClose");
    expect(knownClosed("Equities", at("2026-11-27", "23:59:59"))?.why).toBe("weekly");
  });

  test("outside the calendar's dates it cannot tell, at any size, and never throws", () => {
    expect(knownClosed("Gold", at("2027-09-06", "19:00:00"))).toEqual(CANNOT);
    expect(knownClosed("Gold", at("2026-09-06", "12:00:00"))).toEqual(CANNOT);
    for (const t of [253_402_516_800n, 9_000_000_000_000n, -9_000_000_000_000n])
      expect(knownClosed("Equities", t)).toEqual(CANNOT);
  });

  test("the campaign: kinds 0 and 8 on gold or a stock, on every cluster, until the outcome is recorded", () => {
    const thanksgiving = at("2026-11-26", "19:45:00");
    const flagged = { hours: "Gold", closed: { why: "earlyClose", date: "2026-11-26", closesAt: "19:30" } } as const;
    expect(closedDeadlineOf(campaign(GOLD, thanksgiving), "devnet")).toEqual(flagged);
    expect(closedDeadlineOf(campaign(GOLD, thanksgiving), "mainnet")).toEqual(flagged);
    const close = { kind: ReaderKind.PriceAtClose };
    expect(closedDeadlineOf(campaign(GOLD, thanksgiving, close), "devnet")).toEqual(flagged);
    expect(closedDeadlineOf(campaign(GLXY, at("2026-11-26", "18:00:00")), "mainnet")?.hours).toBe("Equities");
    expect(closedDeadlineOf(campaign(GLXY, at("2026-11-26", "18:00:00")), "devnet")).toBeNull(); // unlisted there
    expect(closedDeadlineOf(campaign(BTC, thanksgiving), "devnet")).toBeNull();
    expect(closedDeadlineOf(campaign(GOLD, thanksgiving, { kind: ReaderKind.SupplyAtMost }), "devnet")).toBeNull();
    for (const outcome of [Outcome.Yes, Outcome.No, Outcome.Void])
      expect(closedDeadlineOf(campaign(GOLD, thanksgiving, { outcome }), "devnet")).toBeNull();
    expect(closedDeadlineOf(campaign(GOLD, 9_000_000_000_000n), "devnet")).toEqual({ hours: "Gold", closed: CANNOT });
  });
});
