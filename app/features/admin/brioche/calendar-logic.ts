/**
 * Purpose: the calendar's arithmetic in the browser's own time zone (docs/technical/BRIOCHE.md, Q4): a month as weeks
 *          from Monday, the week around a day (the phone's view), a day's key, the cards grouped by their due day, and
 *          a card moved to another day: its time of day kept, or 18:00 when it had no due date. Pure.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
import type { CardFront } from "./types";

export type Day = { key: string; start: number; inMonth: boolean; today: boolean };

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-11-02" for a moment, in the browser's time zone. */
export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const dayOf = (y: number, m: number, d: number, month: number, now: number): Day => {
  const start = new Date(y, m, d).getTime();
  return { key: dayKey(start), start, inMonth: new Date(start).getMonth() === month, today: dayKey(now) === dayKey(start) };
};

/** Monday-first weeks covering `month` (0 to 11) of `year`, each of seven days. */
export function monthGrid(year: number, month: number, now: number): Day[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const weeks: Day[][] = [];
  for (let i = -lead; i < days; i += 7) {
    weeks.push(Array.from({ length: 7 }, (_, j) => dayOf(year, month, 1 + i + j, month, now)));
  }
  return weeks;
}

/** The Monday-first week around `ms`. */
export function weekOf(ms: number, now: number): Day[] {
  const d = new Date(ms);
  const back = (d.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, j) => dayOf(d.getFullYear(), d.getMonth(), d.getDate() - back + j, d.getMonth(), now));
}

/** The month a step away: { year, month } with the year carried. */
export const shiftMonth = (year: number, month: number, step: number) => {
  const d = new Date(year, month + step, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
};

/** The cards by due day; those without one under "". */
export function byDay(cards: readonly CardFront[]): Map<string, CardFront[]> {
  const out = new Map<string, CardFront[]>();
  for (const c of [...cards].sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0))) {
    const key = c.dueAt === null ? "" : dayKey(c.dueAt);
    out.set(key, [...(out.get(key) ?? []), c]);
  }
  return out;
}

export const DEFAULT_HOUR = 18;

/** The due time on the day that starts at `dayStart`: the old time of day kept, or 18:00 when there was none. */
export function onDay(dueAt: number | null, dayStart: number): number {
  const day = new Date(dayStart);
  const old = dueAt === null ? null : new Date(dueAt);
  day.setHours(old ? old.getHours() : DEFAULT_HOUR, old ? old.getMinutes() : 0, 0, 0);
  return day.getTime();
}

/** The start of the day `step` days from the one `ms` falls on (the keyboard's move). */
export const dayAfter = (ms: number, step: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + step).getTime();
};
