/**
 * Purpose: the campaign page's flag rule (app/features/feed-hours/closed-days.ts, `knownClosed` and `closedDeadlineOf`;
 *          QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c) held to Pyth's published schedules (./pyth-schedule.ts), read
 *          in New York time: over every quarter hour from the calendar's first date to its last, both seasons, the flag
 *          says closed exactly where Pyth's schedule has the price not updated (an early close's margin aside, flagged
 *          on purpose), so it makes no false claim and misses none, gold's daily break and the daylight-saving hours
 *          included; the weekly schedule is Pyth's verbatim; a closed weekly time outside the dates is known closed,
 *          an open one cannot be told, at any size; nothing once the outcome is recorded; on every cluster (M-2). Needs
 *          no binary, no network. Filter: `bun test tests/ -t "the page's flag rule"`.
 * Version: 0.3.0 (Sprint 46's fix round: date-exact in New York time, red team M3 and L4, diff audit I-6; 0.2.0, Sprint
 *          46: the every-season spans; 0.1.0, Sprint 45's fix round)
 * Sprint:  45 (lane qw's fix round: red team M-1, M-2, L-7; privacy 2); 46
 */
import { describe, expect, test } from "bun:test";

import { hexToBytes, Outcome, ReaderKind, type Campaign } from "@brot/sdk/read";

import { CALENDAR, CALENDAR_FIRST_DAY, CALENDAR_LAST_DAY } from "../../app/features/feed-hours/calendar";
import { closedDeadlineOf, EARLY_CLOSE_MARGIN_SECONDS, knownClosed } from "../../app/features/feed-hours/closed-days";
import { newYorkOf, PYTH_WEEKLY } from "../../app/features/feed-hours/ny-hours";
import { at, dayOf, parse, PYTH, pythOpen } from "./pyth-schedule";

const GOLD = hexToBytes("765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2");
const BTC = hexToBytes("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43");
const GLXY = hexToBytes("67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa");
const CANNOT = { why: "cannotTell", first: CALENDAR_FIRST_DAY, last: CALENDAR_LAST_DAY } as const;
const WEEKLY = { why: "weekly" } as const;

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
  test("every quarter hour, first date to last, both seasons: flagged exactly where Pyth's schedule is closed", () => {
    for (const hours of ["Gold", "Equities"] as const) {
      const p = parse(PYTH[hours]);
      const counts = { flagged: 0, missed: 0, falseClaims: 0, cannotTell: 0 };
      for (let t = dayOf(CALENDAR_FIRST_DAY); t < dayOf(CALENDAR_LAST_DAY) + 86_400n; t += 900n) {
        const closed = knownClosed(hours, t);
        const pythClosed = !pythOpen(p, t);
        if (closed?.why === "cannotTell") {
          // Only where New York's date is not yet, or no longer, the calendar's, and the weekly schedule is open.
          counts.cannotTell += 1;
          const ny = newYorkOf(t)!.date;
          expect([hours, Number(t), ny < CALENDAR_FIRST_DAY || ny > CALENDAR_LAST_DAY, pythClosed]).toEqual([
            hours,
            Number(t),
            true,
            false,
          ]);
          continue;
        }
        if (closed !== null) counts.flagged += 1;
        if (closed === null && pythClosed) counts.missed += 1;
        if (closed !== null && !pythClosed && !inMargin(hours, t)) counts.falseClaims += 1;
      }
      expect([hours, counts.missed, counts.falseClaims]).toEqual([hours, 0, 0]);
      expect(counts.flagged).toBeGreaterThan(5_000);
      expect(counts.cannotTell).toBeLessThan(40);
    }
  });

  test("the weekly schedule is Pyth's, verbatim, and its every hour counts, the daily break and both seasons", () => {
    for (const hours of ["Gold", "Equities"] as const) expect(PYTH_WEEKLY[hours]).toEqual(parse(PYTH[hours]).weekly);
    // The red team's spot checks: closed by Pyth, now flagged.
    const closed: ["Gold" | "Equities", string, string][] = [
      ["Equities", "2027-06-09", "20:30:00"], // 16:30 New York, a summer Wednesday
      ["Equities", "2026-12-02", "14:00:00"], // 09:00 New York, a winter Wednesday
      ["Gold", "2026-12-01", "22:30:00"], // 17:30 New York, gold's daily break, winter
      ["Gold", "2027-06-08", "21:30:00"], // 17:30 New York, gold's daily break, summer
      ["Gold", "2027-06-11", "21:30:00"], // 17:30 New York on a summer Friday: the week has ended
      ["Gold", "2026-11-21", "12:00:00"], // Saturday
      ["Gold", "2026-11-22", "21:59:59"], // Sunday, before 17:00 New York
      ["Equities", "2026-11-22", "23:59:59"], // Sunday
    ];
    for (const [h, day, time] of closed)
      expect([h, day, time, knownClosed(h, at(day, time))]).toEqual([h, day, time, WEEKLY]);
    // Updated by Pyth, so never flagged: gold at 16:00 New York on a Tuesday, its Sunday 18:00 opening, stocks at 15:30.
    expect(knownClosed("Gold", at("2026-11-24", "21:00:00"))).toBeNull();
    expect(knownClosed("Gold", at("2027-06-06", "22:00:00"))).toBeNull();
    expect(knownClosed("Equities", at("2026-11-24", "20:30:00"))).toBeNull();
    expect(knownClosed("Equities", at("2027-06-09", "13:30:00"))).toBeNull();
  });

  test("a listed holiday's whole New York day, and an early close from its margin to its evening reopen", () => {
    expect(knownClosed("Gold", at("2026-12-25", "12:00:00"))).toEqual({ why: "holiday", date: "2026-12-25" });
    expect(knownClosed("Equities", at("2027-03-26", "23:59:59"))).toEqual({ why: "holiday", date: "2027-03-26" });
    // 00:00 UTC on 2026-12-25 is 19:00 New York on 12-24, after that day's early close.
    expect(knownClosed("Gold", at("2026-12-25", "00:00:00"))?.why).toBe("earlyClose");
    const early = { why: "earlyClose", date: "2026-11-26", closesAt: "19:30" } as const;
    expect(knownClosed("Gold", at("2026-11-26", "19:23:59"))).toBeNull();
    expect(knownClosed("Gold", at("2026-11-26", "19:24:00"))).toEqual(early);
    expect(knownClosed("Gold", at("2026-11-26", "22:59:59"))).toEqual(early);
    expect(knownClosed("Gold", at("2026-11-26", "23:00:00"))).toBeNull();
    expect(knownClosed("Equities", at("2026-11-27", "20:30:00"))?.why).toBe("earlyClose");
    expect(knownClosed("Equities", at("2026-11-27", "23:59:59"))?.why).toBe("earlyClose");
  });

  test("outside the calendar's dates: a closed weekly time is known, an open one cannot be told, and nothing throws", () => {
    // Saturday 2027-08-07, after the list (red team L4): closed in every week of Pyth's schedule.
    expect(knownClosed("Gold", at("2027-08-07", "12:00:00"))).toEqual(WEEKLY);
    // Weekday times the weekly schedule has open: an unlisted holiday may close them.
    expect(knownClosed("Gold", at("2027-09-06", "19:00:00"))).toEqual(CANNOT);
    expect(knownClosed("Equities", at("2026-09-04", "15:00:00"))).toEqual(CANNOT);
    // Year 10000, a Monday 07:00 New York: before the session; past what a date names: cannot tell.
    expect(knownClosed("Equities", 253_402_516_800n)).toEqual(WEEKLY);
    for (const t of [9_000_000_000_000n, -9_000_000_000_000n]) expect(knownClosed("Equities", t)).toEqual(CANNOT);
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
