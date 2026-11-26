/**
 * Purpose: the answers' names of Sprint 51's four formats (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 14), from the
 *          Cake: a race's answers are its subjects by their tickers (or a curve by its address, shortened) and a last "None"; F9's
 *          are periods said as dates ("Before 2026-12-03", "2026-12-03 to 2026-12-05", the last "Not by 2026-12-09") while every
 *          boundary is at 00:00:00 UTC on a day of its own, else with each boundary's time ("2026-12-03 12:00 UTC"): the program's
 *          boundaries are instants to the second, a period starts at its first instant and ends just before the next one's, never a
 *          calendar week; F10's are count ranges ("0 or 1",
 *          "2 or 3", "4 or 5"); F11's are the six orders of the three subjects, each listing them from the highest change to the
 *          lowest ("SOL, then ETH, then BTC"), or from the lowest to the highest when the question asks for that. Every answer
 *          is named, in the question's own order, never sorted or hidden by money (R-2). English only.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import type { Cake } from "../idl/generated/accounts";
import { Format } from "../idl/generated/types";
import { usedSubjects } from "./cake";
import { cakeSubjectName } from "./cake-names";
import { formatUtc } from "./format";
import { ORDERS } from "./math/pot-verdicts";

const DAY = 86_400n;

/**
 * Whether F9's boundaries (its edges, then its deadline) can be told by their dates: every one at 00:00:00 UTC and no two on the
 * same day. The program's boundaries are instants to the second, so any other question names each boundary by date AND time (UTC).
 */
export const periodsAreDays = (boundaries: readonly bigint[]): boolean =>
  boundaries.every((t) => t % DAY === 0n) && new Set(boundaries.map((t) => t / DAY)).size === boundaries.length;

/** A boundary as a person reads it: "2026-12-03" when the periods are whole days, else "2026-12-03 12:00 UTC" (seconds only if not zero). */
export const instantText = (seconds: bigint, days: boolean): string =>
  days ? formatUtc(seconds).slice(0, 10) : formatUtc(seconds).replace(/:00 UTC$/, " UTC");

/** F9's answers' names from its boundaries (the edges, then the deadline): the first "Before", the last "Not by", the rest "<from> to <to>". */
export function periodNames(edges: readonly bigint[], deadline: bigint, count: number): string[] {
  const all = [...edges, deadline];
  const days = periodsAreDays(all);
  const at = (t: bigint) => instantText(t, days);
  return Array.from({ length: count }, (_, j) =>
    j === 0
      ? `Before ${at(all[0]!)}`
      : j === count - 1
        ? `Not by ${at(deadline)}`
        : `${at(all[j - 1]!)} to ${at(all[j]!)}`,
  );
}

/** A count range `[low, high)` of `0..=most` as a person reads it: "0", "0 or 1", "2 to 5", "4 or more" for the last. */
export function countRangeName(low: number, high: number | null, most: number): string {
  const top = high === null ? most : high - 1;
  if (top <= low) return `${low}`;
  if (high === null && top > low + 1) return `${low} or more`;
  return top === low + 1 ? `${low} or ${top}` : `${low} to ${top}`;
}

/** The names of a race's, F9's, F10's or F11's answers, or `null` for any other format. */
export function newFormatAnswerNames(cake: Cake, unknown: string): string[] | null {
  const subjects = usedSubjects(cake).map((s) => cakeSubjectName(s) ?? unknown);
  const bounds = cake.content.bounds.map((b) => BigInt(b));
  if (cake.format === Format.Race) return cake.answerCount > subjects.length ? [...subjects, "None"] : subjects;
  if (cake.format === Format.When) {
    return periodNames(bounds.slice(0, Math.max(cake.answerCount - 2, 0)), cake.content.deadlineAt, cake.answerCount);
  }
  if (cake.format === Format.HowMany) {
    const edges = bounds.slice(0, Math.max(cake.answerCount - 1, 0)).map(Number);
    const most = subjects.length;
    return Array.from({ length: cake.answerCount }, (_, i) =>
      countRangeName(i === 0 ? 0 : edges[i - 1]!, i === edges.length ? null : edges[i]!, most),
    );
  }
  if (cake.format === Format.Ranking && subjects.length === 3) {
    return ORDERS.map((order) => order.map((i) => subjects[i]).join(", then "));
  }
  return null;
}
