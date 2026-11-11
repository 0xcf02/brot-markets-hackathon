/**
 * Purpose: the calendar the statements count in (Sprint 32; V5-PROGRAM-SPEC 1.0 §9.3, §9.4): a month is a UTC calendar
 *          month (`2027-03`) and a week runs from Monday 00:00 UTC, numbered as ISO 8601 numbers it (`2027-W10`) [PROP,
 *          W0-B's convention: no decision names a time zone], each with its start and its end in Unix seconds (the end
 *          excluded), the month or week a chain time falls in, and the months between two others. Chain times are block
 *          times. A month or week is closed once the indexer's chain time has reached its end. Pure.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */

const DAY = 86_400;
const WEEK = 7 * DAY;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const WEEK_ID = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;

/** A month or week name that is not one. */
export class CalendarRefused extends Error {
  override name = "CalendarRefused";
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const seconds = (ms: number) => Math.floor(ms / 1_000);

/** The UTC month a chain time falls in, as `YYYY-MM`. */
export function monthOf(t: number): string {
  const d = new Date(t * 1_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

function monthParts(month: string): [number, number] {
  const m = MONTH.exec(month);
  if (m === null) throw new CalendarRefused(`not a month: ${month.slice(0, 16)} (YYYY-MM)`);
  return [Number(m[1]), Number(m[2]) - 1];
}

/** The first second of `month` (UTC). */
export function monthStart(month: string): number {
  const [year, index] = monthParts(month);
  return seconds(Date.UTC(year, index, 1));
}

/** The first second after `month`: the next month's start. */
export function monthEnd(month: string): number {
  const [year, index] = monthParts(month);
  return seconds(Date.UTC(year, index + 1, 1));
}

export const nextMonth = (month: string): string => monthOf(monthEnd(month));

/** Every month from `first` to `last`, both included, in order; empty when `last` comes first. */
export function monthsFrom(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = first; monthStart(m) <= monthStart(last); m = nextMonth(m)) out.push(m);
  return out;
}

/** The Monday 00:00 UTC that opens ISO week 1 of `year` (the week holding 4 January). */
function isoYearStart(year: number): number {
  const jan4 = seconds(Date.UTC(year, 0, 4));
  const weekday = (new Date(jan4 * 1_000).getUTCDay() + 6) % 7; // Monday 0
  return jan4 - weekday * DAY;
}

/** The ISO week a chain time falls in, as `YYYY-Www`. */
export function weekOf(t: number): string {
  const d = new Date(t * 1_000);
  const today = seconds(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const monday = today - ((d.getUTCDay() + 6) % 7) * DAY;
  const year = new Date((monday + 3 * DAY) * 1_000).getUTCFullYear(); // the week's Thursday names its year
  return `${year}-W${pad(1 + (monday - isoYearStart(year)) / WEEK)}`;
}

/** The first second of ISO week `week`: its Monday 00:00 UTC. */
export function weekStart(week: string): number {
  const m = WEEK_ID.exec(week);
  if (m === null) throw new CalendarRefused(`not a week: ${week.slice(0, 16)} (YYYY-Www)`);
  const start = isoYearStart(Number(m[1])) + (Number(m[2]) - 1) * WEEK;
  if (weekOf(start) !== week) throw new CalendarRefused(`${week} does not exist: that year has 52 weeks`);
  return start;
}

/** The first second after ISO week `week`. */
export const weekEnd = (week: string): number => weekStart(week) + WEEK;

/** An ISO-8601 UTC time of a Unix time, to the second (`2027-03-16T00:00:00Z`). */
export const isoOf = (t: number): string => new Date(t * 1_000).toISOString().replace(/\.\d{3}Z$/, "Z");

/** A Unix time from an ISO-8601 UTC time written to the second; refused otherwise. */
export function timeOfIso(text: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(text)) throw new CalendarRefused("a time as YYYY-MM-DDTHH:MM:SSZ");
  const t = Date.parse(text);
  if (Number.isNaN(t) || isoOf(seconds(t)) !== text) throw new CalendarRefused(`not a time: ${text}`);
  return seconds(t);
}
