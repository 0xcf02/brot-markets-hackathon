/**
 * Purpose: a pot's answers by name (QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5 and 14), one helper for every surface
 *          that names an answer (the page, the review, My entries, My wins, the shared win): F4's answers are its subjects,
 *          in the question's own order, by their feeds' tickers ("SOL"), with a last "None" where the question has one more
 *          answer than subjects; F5's are its ranges, from the bounds the Cake stores, said exactly at a bound: a range
 *          includes its lower bound and excludes its upper one, so "Below US$60", "US$60 to under US$70", "US$90 or more".
 *          `null` when there is no Cake in hand or its format names no answers here: the caller says "Answer 1", never YES or NO.
 * Version: 0.3.0 (Sprint 51: a race's, F9's, F10's and F11's answers, ./pot-answers-new.ts; 0.2.0, Sprint 50: the bound's
 *          exponent is the Cake record's, the ranges say their lower bound is included, `potRangeOf`; 0.1.0)
 * Sprint:  50 (lane qw: the pot's page for F4 and F5); 51
 *
 * [PROP] A price bound is stored in the feed's own integer, at the exponent the Cake's record holds (written at birth from the
 * live price account) and shown in US dollars with the zeros after the point dropped; a Clock bound in milliseconds; any other
 * source shows its bound as a plain integer.
 */
import type { Cake } from "../idl/generated/accounts";
import { Format, SubjectSource } from "../idl/generated/types";
import { cakeSubjectName } from "./cake-names";
import { usedSubjects } from "./cake";
import { formatScaled } from "./format";
import { newFormatAnswerNames } from "./pot-answers-new";

/** The exponent a price bound is read at when the Cake holds none (the crypto feeds'). */
export const PRICE_BOUND_EXPONENT = -8;

/** A bound as a person reads it: a price in US dollars, a Clock value in milliseconds, anything else the integer. */
export function boundText(cake: Pick<Cake, "subjects" | "subjectCount" | "records">, value: bigint): string {
  const source = usedSubjects(cake)[0]?.source;
  if (source === SubjectSource.PythPrice) {
    const exponent = cake.records[0]?.exponent ?? PRICE_BOUND_EXPONENT;
    const [whole, fraction = ""] = formatScaled(value, exponent).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return `US$${whole}${trimmed ? `.${trimmed}` : ""}`;
  }
  return source === SubjectSource.Clock ? `${value} ms` : value.toString();
}

/**
 * The range a measure falls in: the number of bounds at or below it, so a range includes its lower bound and excludes its
 * upper one (`range_winners`, programs/brot-markets/src/instructions/cakes/pot_outcome.rs); `null` for a Cake with no bounds.
 */
export function potRangeOf(cake: Pick<Cake, "content" | "answerCount">, measure: bigint): number | null {
  const bounds = cake.answerCount - 1;
  if (bounds < 1) return null;
  return cake.content.bounds.slice(0, bounds).filter((b) => b <= measure).length;
}

/** The answers' names in order, or `null` (see the header). `unknown` stands for a feed off the list. */
export function potAnswerNames(cake: Cake | null | undefined, unknown = "an unlisted feed"): string[] | null {
  if (!cake || cake.answerCount < 2) return null;
  if (cake.format === Format.MultipleChoice) {
    const names = usedSubjects(cake).map((s) => cakeSubjectName(s) ?? unknown);
    return cake.answerCount > names.length ? [...names, "None"].slice(0, cake.answerCount) : names;
  }
  if (cake.format === Format.Ranges) {
    const bounds = cake.content.bounds.slice(0, Math.max(0, cake.answerCount - 1));
    const text = (v: bigint) => boundText(cake, v);
    return Array.from({ length: cake.answerCount }, (_, i) =>
      i === 0
        ? `Below ${text(bounds[0]!)}`
        : i === bounds.length
          ? `${text(bounds[i - 1]!)} or more`
          : `${text(bounds[i - 1]!)} to under ${text(bounds[i]!)}`,
    );
  }
  // Sprint 51: a race, when, how many and a ranking name their answers in ./pot-answers-new.ts.
  return newFormatAnswerNames(cake, unknown);
}
