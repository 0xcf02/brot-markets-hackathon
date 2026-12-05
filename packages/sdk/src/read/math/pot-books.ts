/**
 * Purpose: a pot's eight answers' books as the snapshot reads them (`answer_books`, instructions/pots/finalize_rules.rs),
 *          shared by the page's standing (./pot-pays.ts) and the finalize mirror (./pot-take.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import type { Pot } from "../../idl/generated/accounts";
import type { AnswerBook } from "./pot-sums";

/** The pot's books as one `AnswerBook` per answer, in the question's own order. */
export function booksOf(pot: Pick<Pot, "books" | "answerCount">): AnswerBook[] {
  const b = pot.books;
  return Array.from({ length: pot.answerCount }, (_, i) => ({
    pool: b.pool[i] ?? 0n,
    late: b.late[i] ?? 0n,
    turbo: b.turbo[i] ?? 0n,
    lateTurbo: b.lateTurbo[i] ?? 0n,
    weighted: b.weighted[i] ?? 0n,
    weightedTurbo: b.weightedTurbo[i] ?? 0n,
  }));
}
