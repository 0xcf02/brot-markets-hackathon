/**
 * Purpose: the answers' names of Sprint 51's four formats (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 14), from the
 *          Cake: a race's answers are its subjects by their tickers (or a curve by its address, shortened) and a last "None"; F9's
 *          are periods said as dates ("Before 2026-12-03", "2026-12-03 to 2026-12-05", the last "Not by 2026-12-09"; a period
 *          includes its lower bound and excludes its upper one, and never a calendar week); F10's are count ranges ("0 or 1",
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

/** A time in seconds as the day it falls on, in UTC: "2026-12-03". */
const dayOf = (seconds: bigint): string => formatUtc(seconds).slice(0, 10);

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
    const edges = bounds.slice(0, Math.max(cake.answerCount - 2, 0));
    const deadline = cake.content.deadlineAt;
    const all = [...edges, deadline];
    return Array.from({ length: cake.answerCount }, (_, j) =>
      j === 0
        ? `Before ${dayOf(all[0]!)}`
        : j === cake.answerCount - 1
          ? `Not by ${dayOf(deadline)}`
          : `${dayOf(all[j - 1]!)} to ${dayOf(all[j]!)}`,
    );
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
