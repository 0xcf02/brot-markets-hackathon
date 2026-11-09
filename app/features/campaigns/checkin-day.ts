/**
 * Purpose: a check-in campaign's words (the seventh kind, CheckinMirror, devnet only): the event a mirror's record
 *          copies, by record address, and the day a deadline closes, as "Wed 11 Nov": the UTC date of the day's start
 *          (`deadline − 86,400`), so an event whose days start after midnight UTC, as IslandDAO V5's at 03:00, reads
 *          its own local date.
 * Version: 0.1.0
 * Sprint:  the IslandDAO check-in mirror (2026-11-09)
 */

/** The events Brot's check-in mirror copies, by record (services/checkin-mirror). */
export const CHECKIN_EVENTS: Readonly<Record<string, string>> = {
  CUA6UU2zbM9ZZeWyF1nR2uMpG6zEPM4XJ3epsvgQKwWB: "IslandDAO V5",
};

/** The event's name for a mirror's record, or null for a record this site does not know. */
export const checkinEventOf = (record: string): string | null => CHECKIN_EVENTS[record] ?? null;

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "Wed 11 Nov" for the day that ends at `deadlineAt`; null without a deadline. */
export function checkinDayText(deadlineAt: bigint | null | undefined): string | null {
  if (deadlineAt === null || deadlineAt === undefined) return null;
  return DAY.format(new Date(Number(deadlineAt - 86_400n) * 1000)).replace(",", "");
}
