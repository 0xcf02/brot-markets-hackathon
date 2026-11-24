/**
 * Purpose: Pyth's weekly schedules for the two windowed price classes, in New York time as Pyth publishes them, and a
 *          moment read in New York time (daylight saving included) through `Intl` with the zone named, so nothing is
 *          read from the visitor's device: its date, weekday and second of the day. The page's flag
 *          (./closed-days.ts `knownClosed`) evaluates a deadline against these, and against the calendar's overrides,
 *          exactly as Pyth's schedule does (red team M3, L4; diff audit I-6).
 * Version: 0.1.0
 * Sprint:  46 (lane qw's fix round)
 *
 * The weekly strings are Pyth's Benchmarks metadata `schedule`, Monday first, read 2026-11-19 (./calendar.ts'
 * sources): tests/site/feed-hours-flag.test.ts holds them to the published strings verbatim. A moment past what a
 * `Date` can name gives `null`, and the flag then cannot tell.
 */
import type { ClosedHours } from "./calendar";

/** Pyth's weekly schedule of each class, Monday first, New York time (`HHMM-HHMM` ranges joined by `&`, `C` closed). */
export const PYTH_WEEKLY: Readonly<Record<ClosedHours, readonly string[]>> = {
  Gold: [
    "0000-1700&1800-2400",
    "0000-1700&1800-2400",
    "0000-1700&1800-2400",
    "0000-1700&1800-2400",
    "0000-1700",
    "C",
    "1800-2400",
  ],
  Equities: ["0930-1600", "0930-1600", "0930-1600", "0930-1600", "0930-1600", "C", "C"],
};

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
/** The largest time a `Date` names, in milliseconds either side of 1970. */
const DATE_MS_MAX = 8_640_000_000_000_000;

export type NewYorkTime = { date: string; weekday: number; second: number };

/** `unix` in New York time: its date (YYYY-MM-DD), weekday (Monday 0) and second of the day; `null` past a `Date`. */
export function newYorkOf(unix: bigint): NewYorkTime | null {
  const ms = Number(unix) * 1000;
  if (!Number.isFinite(ms) || Math.abs(ms) > DATE_MS_MAX) return null;
  const p = Object.fromEntries(NY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  // New York's offset is whole hours, so the second within the minute is the UTC one.
  const withinMinute = Number(((unix % 60n) + 60n) % 60n);
  const second = (Number(p.hour) * 60 + Number(p.minute)) * 60 + withinMinute;
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: DAYS.indexOf(p.weekday), second };
}

/** A schedule's open ranges, in seconds of the New York day: `C` none, `O` the whole day. */
function ranges(spec: string): (readonly [number, number])[] {
  if (spec === "C") return [];
  if (spec === "O") return [[0, 86_400]];
  const at = (t: string) => (Number(t.slice(0, 2)) * 60 + Number(t.slice(2))) * 60;
  return spec.split("&").map((range) => {
    const [from, to] = range.split("-");
    return [at(from), at(to)] as const;
  });
}

/** Whether `spec` has the price updated at `second` of its New York day (ranges start included, end excluded). */
export const openAt = (spec: string, second: number): boolean =>
  ranges(spec).some(([from, to]) => from <= second && second < to);

/** Seconds until the open range at `second` ends, when it ends before midnight; `null` when closed or open to 24:00. */
export function secondsToClose(spec: string, second: number): number | null {
  const open = ranges(spec).find(([from, to]) => from <= second && second < to);
  return open !== undefined && open[1] < 86_400 ? open[1] - second : null;
}
