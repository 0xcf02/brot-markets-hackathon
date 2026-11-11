/**
 * Purpose: a check-in campaign's words (the seventh kind, CheckinMirror, devnet only): the event a mirror's record
 *          copies, by record address, and the day a deadline closes, as "Wed 11 Nov": the UTC date of the day's start
 *          (`deadline − 86,400`), so an event whose days start after midnight UTC, as IslandDAO V5's at 03:00, reads
 *          its own local date. An event may also carry the house's question for its final day, reviewed copy in
 *          this file (never creator-supplied text), which a campaign on that day asks instead of the template's.
 * Version: 0.3.0 (2026-11-10: the mirror's second record of IslandDAO V5; 0.2.0, the final day's question; 0.1.0,
 *          the event and day)
 * Sprint:  the IslandDAO check-in mirror (2026-11-09)
 */

type CheckinEvent = {
  name: string;
  /** The end of the event's final day (unix seconds), a campaign deadline. */
  finalDayEnd?: bigint;
  /** The question a campaign closing at `finalDayEnd` asks, from its target. */
  finalDayQuestion?: (target: string) => string;
};

const ISLANDDAO_V5: CheckinEvent = {
  name: "IslandDAO V5",
  finalDayEnd: 1_794_452_400n, // Wed 11 Nov 2026 ends (03:00 UTC on the 12th)
  finalDayQuestion: (target) =>
    `One last push for the culture! Will we see ${target} check-ins on the final day of IslandDAO V5?`,
};

/**
 * The events Brot's check-in mirror copies, by record (services/checkin-mirror). A record copy holds the same bytes
 * under the same mirror key (MIRROR_RECORD_COPY), so it names the same event.
 */
export const CHECKIN_EVENTS: Readonly<Record<string, CheckinEvent>> = {
  CUA6UU2zbM9ZZeWyF1nR2uMpG6zEPM4XJ3epsvgQKwWB: ISLANDDAO_V5,
  CFBX7LeqXNLzLkVbXERJpeYCEjKJmaLgkC8nS53c4McM: ISLANDDAO_V5, // copy 2, from 2026-11-10
};

/** The event's name for a mirror's record, or null for a record this site does not know. */
export const checkinEventOf = (record: string): string | null => CHECKIN_EVENTS[record]?.name ?? null;

/** The event's final-day question, when the campaign closes at the end of that day; null otherwise. */
export function checkinFinalDayQuestion(record: string, deadlineAt: bigint | null | undefined, target: string) {
  const event = CHECKIN_EVENTS[record];
  if (!event?.finalDayQuestion || deadlineAt === null || deadlineAt === undefined) return null;
  return deadlineAt === event.finalDayEnd ? event.finalDayQuestion(target) : null;
}

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** "Wed 11 Nov" for the day that ends at `deadlineAt`; null without a deadline. */
export function checkinDayText(deadlineAt: bigint | null | undefined): string | null {
  if (deadlineAt === null || deadlineAt === undefined) return null;
  return DAY.format(new Date(Number(deadlineAt - 86_400n) * 1000)).replace(",", "");
}
