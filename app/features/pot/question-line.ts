/**
 * Purpose: a pot's question as one sentence (QUESTION-FORMATS-SPEC 1.0.5 section 6.0; Sprint 50), from the catalogue's template
 *          for its format and the answers' names: "Which rises most by <date>: a, b or c?", "Where does <subject> close on
 *          <date>: <ranges>?". Pure.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { cakeSubjectName, FORMAT_TEMPLATES, Format, formatUtc, usedSubjects, type Cake } from "@brot/sdk/read";

import { POT_COPY } from "./copy";
import { factsOfCake, newQuestionLine } from "./question-new";

/** "a, b or c". */
const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

/** The question's sentence, from the catalogue's template for its format (section 6.0); its "?" stays. */
export function questionOf(cake: Cake, names: readonly string[]): string {
  // Sprint 51: a race, when, how many and a ranking are told by ./question-new.ts.
  const fresh = factsOfCake(cake, names);
  if (fresh) return newQuestionLine(fresh);
  const date = formatUtc(cake.content.deadlineAt);
  if (cake.format === Format.MultipleChoice) {
    const verb = cake.content.orderDesc ? "falls" : "rises";
    return `Which ${verb} most by ${date}: ${listed(names)}?`;
  }
  if (cake.format === Format.Ranges) {
    const subject = usedSubjects(cake)[0];
    const what = (subject && cakeSubjectName(subject)) ?? "it";
    return FORMAT_TEMPLATES.F5.en.replace("{subject}", what).replace("{date}", date).replace("{ranges}", listed(names));
  }
  // Sprint 52: a typed guess is the catalogue's own sentence for it (FORMAT_TEMPLATES.F7: "Guess <subject>'s closing value on <date>.").
  if (cake.format === Format.Guess) {
    const subject = usedSubjects(cake)[0];
    return FORMAT_TEMPLATES.F7.en
      .replace("{subject}", (subject && cakeSubjectName(subject)) ?? "it")
      .replace("{date}", date);
  }
  return POT_COPY.kindOf(cake.format);
}
