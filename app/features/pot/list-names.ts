/**
 * Purpose: a listed pot's answers by name, in the question's own order (Sprint 50; Sprint 51 added the four formats' names from the
 *          route): a subject by its feed's ticker, "None", a range by its bounds, a period or a count range or a ranking's order
 *          as ./answer-names-new.ts says them, else "Answer n". Split from ./list-model.ts in the fix round. Pure.
 * Version: 0.1.0
 * Sprint:  50 (lane qw); 51
 */
import { feedLabel, feedSymbol, formatScaled } from "@brot/sdk/read";
import type { PotSummary } from "@brot/sdk/schemas";

import { newRouteAnswerName } from "./answer-names-new";

type Names = PotSummary["names"];

/**
 * One bound of a range as a person reads it (price in US dollars at the route's exponent, a Clock value in ms); `null` where
 * it cannot be said: a price bound with no exponent from the route is never scaled by a guess (the Cake has it from birth,
 * but the route sends `null` until a record carries one).
 */
function boundOf(value: string | null | undefined, names: NonNullable<Names>): string | null {
  if (value === null || value === undefined) return "?";
  const big = BigInt(value);
  if (names.unit === "price") {
    if (names.exponent === null || names.exponent === undefined) return null;
    const [whole, fraction = ""] = formatScaled(big, names.exponent).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return `US$${whole}${trimmed ? `.${trimmed}` : ""}`;
  }
  return names.unit === "ms" ? `${value} ms` : value;
}

/** A pot's answers by name, in the question's own order; "Answer n" for any the route could not name. */
export function answerNames(names: Names | undefined, count: number): string[] {
  const fallback = (i: number) => `Answer ${i + 1}`;
  if (!names) return Array.from({ length: count }, (_, i) => fallback(i));
  // A subject by its ticker, or a house curve by its address, shortened.
  const subjectName = (s: number): string | null => {
    const subject = names.subjects[s];
    if (!subject) return null;
    if (subject.source === "DbcGraduation")
      return subject.key ? `Curve ${subject.key.slice(0, 4)}…${subject.key.slice(-4)}` : null;
    const symbol = subject.key ? feedSymbol(subject.key) : null;
    return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : null;
  };
  return Array.from({ length: count }, (_, i) => {
    const a = names.answers.find((x) => x.index === i);
    if (!a || a.kind === "unknown") return fallback(i);
    // Sprint 51: a period said as dates, a count range as counts, a ranking's order as its subjects in order.
    const fresh = newRouteAnswerName(names, a, subjectName);
    if (fresh !== null) return fresh;
    if (names.format === "Race" && a.kind === "none") return "None";
    if (a.kind === "subject" && a.subject !== null && a.subject !== undefined)
      return subjectName(a.subject) ?? fallback(i);
    if (a.kind === "order") return fallback(i);
    if (a.kind === "range") {
      const [low, high] = [a.low, a.high];
      const [lo, hi] = [boundOf(low, names), boundOf(high, names)];
      if (lo === null || hi === null) return fallback(i);
      if (low === null || low === undefined) return high === null || high === undefined ? fallback(i) : `Below ${hi}`;
      if (high === null || high === undefined) return `${lo} or more`;
      return `${lo} to under ${hi}`;
    }
    if (a.kind === "none") return "None";
    return fallback(i);
  });
}
