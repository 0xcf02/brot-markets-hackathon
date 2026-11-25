/**
 * Purpose: a pot's answers by name (QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5 and 14), one helper for every surface
 *          that names an answer (the page, the review, My entries, My wins, the shared win): F4's answers are its subjects,
 *          in the question's own order, by their feeds' tickers ("SOL"), with a last "None" where the question has one more
 *          answer than subjects; F5's are its ranges, from the bounds the Cake stores, "Below US$60", "US$60 to US$70",
 *          "Above US$90". `null` when there is no Cake in hand or its format names no answers here: the caller says
 *          "Answer 1", never YES or NO.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: the pot's page for F4 and F5)
 *
 * [PROP] A price bound is stored in the feed's integer at exponent -8 (the unit of the Cake's other price values) and
 * shown in US dollars with the zeros after the point dropped; any other source shows its bound as a plain integer, with its
 * unit where the source has one (milliseconds on the Clock). The ranges' stored bounds are lane qp's F5 shape: the
 * mirror follows it when it lands.
 */
import type { Cake } from "../idl/generated/accounts";
import { Format, SubjectSource } from "../idl/generated/types";
import { cakeSubjectName } from "./cake-names";
import { usedSubjects } from "./cake";
import { formatScaled } from "./format";

/** The stored exponent of a price bound (`E8` in the kit). */
export const PRICE_BOUND_EXPONENT = -8;

/** A bound as a person reads it: a price in US dollars, a Clock value in milliseconds, anything else the integer. */
export function boundText(cake: Pick<Cake, "subjects" | "subjectCount">, value: bigint): string {
  const source = usedSubjects(cake)[0]?.source;
  if (source === SubjectSource.PythPrice) {
    const [whole, fraction = ""] = formatScaled(value, PRICE_BOUND_EXPONENT).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return `US$${whole}${trimmed ? `.${trimmed}` : ""}`;
  }
  return source === SubjectSource.Clock ? `${value} ms` : value.toString();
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
          ? `Above ${text(bounds[i - 1]!)}`
          : `${text(bounds[i - 1]!)} to ${text(bounds[i]!)}`,
    );
  }
  return null;
}
