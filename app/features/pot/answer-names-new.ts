/**
 * Purpose: the answers' names of Sprint 51's four formats from the read API's route (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to
 *          6.11 and 14; lane qs's `ed5f21aa`): a period's `low` (inclusive) and `high` (exclusive) are Unix seconds, said as dates
 *          ("Before 2026-12-03", "2026-12-03 to 2026-12-05", the last "Not by 2026-12-09"); a count range's are counts ("0 or 1",
 *          "2 or 3", "4 or 5"); a ranking's answer carries its `order`, said as the subjects in that order ("SOL, then ETH, then
 *          BTC"); a race's are its subjects and "None". The same names the live page gives from the Cake (the SDK's
 *          `potAnswerNames`), so a card, a closed page and a live page never disagree. `null` for a name this does not read.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { countRangeName, instantText, periodsAreDays } from "@brot/sdk/read";
import type { PotNames } from "@brot/sdk/schemas";

type Answer = PotNames["answers"][number];

/** The period boundaries a route names: every period's low and high and the deadline (the same set the Cake's edges and deadline make). */
const boundariesOf = (names: PotNames): bigint[] => [
  ...new Set(
    [...names.answers.flatMap((x) => [x.low, x.high]), names.deadline_at]
      .filter((v): v is string => typeof v === "string")
      .map((v) => BigInt(v)),
  ),
];

/** The name of answer `a` of a question of one of the four formats, or `null` to leave it to the caller. */
export function newRouteAnswerName(
  names: PotNames,
  a: Answer,
  subjectName: (subject: number) => string | null,
): string | null {
  if (names.format === "When") {
    const days = periodsAreDays(boundariesOf(names));
    const at = (seconds: string) => instantText(BigInt(seconds), days);
    if (a.kind === "none") return `Not by ${at(names.deadline_at)}`;
    if (a.kind !== "range") return null;
    if (a.low === null || a.low === undefined) return a.high ? `Before ${at(a.high)}` : null;
    return `${at(a.low)} to ${at(a.high ?? names.deadline_at)}`;
  }
  if (names.format === "HowMany" && a.kind === "range") {
    const low = a.low === null || a.low === undefined ? 0 : Number(a.low);
    const high = a.high === null || a.high === undefined ? null : Number(a.high);
    return countRangeName(low, high, names.subjects.length);
  }
  if (names.format === "Ranking" && a.kind === "order" && a.order) {
    const named = a.order.map((i) => subjectName(i));
    return named.every((n) => n !== null) ? named.join(", then ") : null;
  }
  return null;
}
