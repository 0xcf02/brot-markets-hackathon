/**
 * Purpose: the notes under a pot's answers (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.5, 7.7 and 14; Sprint 50): the F-07 note
 *          when every entry sits on one answer, the "falls most" note, a ranges question's rule (a range includes its lower bound
 *          and excludes its upper one), the Clock's "close to predictable" sentence and the opening prize's return, in that order.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import {
  formatBps,
  Format,
  SubjectSource,
  usedSubjects,
  potSitsOnOneAnswer,
  type Cake,
  type Pot,
} from "@brot/sdk/read";

import { POT_COPY } from "./copy";

/** The pot's notes in the page's order; `open` is whether entries are still open. */
export function potNotes(pot: Pot, cake: Cake, open: boolean): string[] {
  const notes: string[] = [];
  if (open && potSitsOnOneAnswer(pot)) notes.push(POT_COPY.oneAnswer(formatBps(pot.feeBps).replace(".00%", "%")));
  if (cake.format === Format.MultipleChoice && cake.content.orderDesc) notes.push(POT_COPY.fallsMost);
  if (cake.format === Format.Ranges) notes.push(POT_COPY.rangeRule);
  if (usedSubjects(cake).some((s) => s.source === SubjectSource.Clock)) notes.push(POT_COPY.paceNote);
  notes.push(POT_COPY.prizeBack);
  return notes;
}
