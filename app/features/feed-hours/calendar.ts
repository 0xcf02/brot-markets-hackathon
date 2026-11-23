/**
 * Purpose: the site's calendar of US closures for the two windowed price classes (QUESTION-FORMATS-SPEC 1.0.2 section
 *          7.10, P-1c: "holidays are refused by the site only: the program knows no calendar"): every holiday and early
 *          close of gold (`Metal.XAU/USD`) and of equities (`Equity.` feeds) from 2026-09-07 through 2027-07-05, each a
 *          UTC date, its kind, the UTC time an early close ends the day's session (and, where the evening session comes
 *          back, the time it does), Pyth's own override (New York time, verbatim) and its source. Outside those dates
 *          the site knows nothing, so the box refuses and the page's flag says it cannot tell (./closed-days.ts).
 * Version: 0.2.0 (Sprint 45's fix round: the evening reopen of gold's early closes, for the page's flag; the refresh
 *          note names a late open; 0.1.0, the calendar)
 * Sprint:  45 (lane qw: the calendar [FD 2026-11-17, P-1c, page 6])
 *
 * Sources, read 2026-11-19, no key: each feed's `schedule` in Pyth's public Benchmarks metadata, whose holiday list is
 * the source of every entry (it runs from 0907 to 0705, September 2026 to July 2027, year-less and in order); and, for
 * equities, the NYSE's own holiday and early-close table, which agrees with Pyth's on every date here. No aggregator.
 * tests/site/feed-hours-calendar.test.ts evaluates Pyth's two schedule strings in New York time and holds every entry,
 * and every quarter hour of every day between them, to them; one of its tests fails 60 days before the last date.
 *
 * Refresh it before 2027-07-05 from the same two sources, and extend `CALENDAR_LAST_DAY` with it. A New York override
 * that drops a day's evening session (`MMDD/0000-1700`, `MMDD/C`) also closes the first hours of the next UTC day: in
 * this list every such next day is a Saturday or a holiday already, but a refresh may bring one that is not, and it
 * then needs a kind this list does not have, a late open (the session starting late on that UTC day). The calendar's
 * test fails at the refresh if that happens.
 */

/** A windowed price class (the SDK's `FeedHours` without "AroundTheClock"). */
export type ClosedHours = "Equities" | "Gold";

export type Closure = {
  /** The UTC date the closure falls on (YYYY-MM-DD). */
  date: string;
  hours: ClosedHours;
  /** A holiday closes the whole UTC day; an early close ends the session at `closesAt` (UTC, HH:MM). */
  kind: "holiday" | "earlyClose";
  closesAt?: string;
  /** Where the evening session returns the same UTC day (gold's `&1800-2400`): the time it does (UTC, HH:MM). */
  reopensAt?: string;
  /** Pyth's override in its schedule, New York time, verbatim (`MMDD/C` or `MMDD/<hours>`). */
  pyth: string;
  /** The published schedules it comes from. */
  sources: readonly string[];
};

/** The sources, as links. */
export const CALENDAR_SOURCES = {
  pythGold:
    "https://benchmarks.pyth.network/v1/price_feeds/765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2",
  pythEquities:
    "https://benchmarks.pyth.network/v1/price_feeds/67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa",
  nyse: "https://www.nyse.com/markets/hours-calendars",
} as const;

/** The first and the last UTC date the calendar covers, and the day it was read. */
export const CALENDAR_FIRST_DAY = "2026-09-07";
export const CALENDAR_LAST_DAY = "2027-07-05";
export const CALENDAR_READ_ON = "2026-11-19";

const S = CALENDAR_SOURCES;
const gold = (date: string, pyth: string, closesAt?: string, reopensAt?: string): Closure => ({
  date,
  hours: "Gold",
  kind: closesAt === undefined ? "holiday" : "earlyClose",
  ...(closesAt === undefined ? {} : { closesAt }),
  ...(reopensAt === undefined ? {} : { reopensAt }),
  pyth,
  sources: [S.pythGold],
});
const equities = (date: string, pyth: string, closesAt?: string): Closure => ({
  ...gold(date, pyth, closesAt),
  hours: "Equities",
  sources: [S.pythEquities, S.nyse],
});

/**
 * Every closure, by date. New York runs on EDT (UTC−4) until 2026-11-01 and from 2027-03-14, on EST (UTC−5) between,
 * so gold's 18:00 evening session returns at 22:00 or 23:00 UTC. Gold's two closes after 20:00 UTC (12-31 and 03-25)
 * end no window, and are kept so the list is Pyth's whole.
 */
export const CALENDAR: readonly Closure[] = [
  gold("2026-09-07", "0907/0000-1430&1800-2400", "18:30", "22:00"), // Labor Day
  equities("2026-09-07", "0907/C"),
  gold("2026-11-26", "1126/0000-1430&1800-2400", "19:30", "23:00"), // Thanksgiving
  equities("2026-11-26", "1126/C"),
  gold("2026-11-27", "1127/0000-1445", "19:45"),
  equities("2026-11-27", "1127/0930-1300", "18:00"),
  gold("2026-12-24", "1224/0000-1345", "18:45"),
  equities("2026-12-24", "1224/0930-1300", "18:00"),
  gold("2026-12-25", "1225/C"), // Christmas
  equities("2026-12-25", "1225/C"),
  gold("2026-12-31", "1231/0000-1700", "22:00"),
  gold("2027-01-01", "0101/C"), // New Year's Day
  equities("2027-01-01", "0101/C"),
  gold("2027-01-18", "0118/0000-1430&1800-2400", "19:30", "23:00"), // Martin Luther King, Jr. Day
  equities("2027-01-18", "0118/C"),
  gold("2027-02-15", "0215/0000-1430&1800-2400", "19:30", "23:00"), // Washington's Birthday
  equities("2027-02-15", "0215/C"),
  gold("2027-03-25", "0325/0000-1700", "21:00"),
  gold("2027-03-26", "0326/C"), // Good Friday
  equities("2027-03-26", "0326/C"),
  gold("2027-05-31", "0531/0000-1430&1800-2400", "18:30", "22:00"), // Memorial Day
  equities("2027-05-31", "0531/C"),
  gold("2027-06-18", "0618/0000-1300", "17:00"), // Juneteenth, observed
  equities("2027-06-18", "0618/C"),
  gold("2027-07-05", "0705/0000-1430&1800-2400", "18:30", "22:00"), // Independence Day, observed
  equities("2027-07-05", "0705/C"),
];
