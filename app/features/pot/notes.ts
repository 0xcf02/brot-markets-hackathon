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
  Origin,
  SubjectSource,
  usedSubjects,
  potSitsOnOneAnswer,
  type Cake,
  type Pot,
} from "@brot/sdk/read";

import { POT_COPY } from "./copy";

const pct = (bps: number) => formatBps(bps).replace(".00%", "%");

/**
 * The F-07 note: nobody-right takes Brot's fee and the creator's share (a house pot's share is Brot's, so Brot keeps both:
 * section 7.4's "Brot keeps US$100, the creator US$10 and US$890 goes back").
 */
export const oneAnswerNote = (pot: Pot): string =>
  pot.origin === Origin.House
    ? POT_COPY.oneAnswer(pct(pot.feeBps + pot.creatorShareBps), null)
    : POT_COPY.oneAnswer(pct(pot.feeBps), pct(pot.creatorShareBps));

/** The pot's notes in the page's order; `open` is whether entries are still open. */
export function potNotes(pot: Pot, cake: Cake, open: boolean): string[] {
  const notes: string[] = [];
  if (open && potSitsOnOneAnswer(pot)) notes.push(oneAnswerNote(pot));
  if (cake.format === Format.MultipleChoice && cake.content.orderDesc) notes.push(POT_COPY.fallsMost);
  if (cake.format === Format.Ranges) notes.push(POT_COPY.rangeRule);
  if (usedSubjects(cake).some((s) => s.source === SubjectSource.Clock)) notes.push(POT_COPY.paceNote);
  notes.push(POT_COPY.prizeBack);
  return notes;
}
