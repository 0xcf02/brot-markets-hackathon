/**
 * Purpose: what the signed-bytes summary trusts of a pot join's typed guess (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52's fix round,
 *          Sprint 53's red team L5, split out of ./summary-pot.ts): the program (`join_core.rs`, `join_slots.rs`, `join_guess.rs`) takes a
 *          guess only on a typed guess's pot, on answer 0, on the question's grid, and never negative; a pot with answers takes none
 *          (`BadInstructionData`). So a nonzero guess is trusted only on a pot the screen read as a guess's with answer 0, and, once the
 *          pot's Cake was read too, only on its grid; a zero guess is the plain join's. The bytes name no pot, so nothing is trusted
 *          that the screen did not read. A refusal here is a sentence the page can show; the program refuses the same bytes with its own
 *          error.
 * Version: 0.1.0
 * Sprint:  53 (lane qw, the delta red team L5)
 */
import type { Cake, Pot } from "../idl/generated/accounts";
import { Format } from "../idl/generated/types";
import { onGuessGrid } from "../read/validate/pot-guess-grid";

type Slots = Record<string, { address: string }>;

/** Why a join's guess is not what the program takes, or `null`. */
export function joinGuessProblem(
  d: Record<string, any>,
  a: Slots,
  ctx: { pots?: ReadonlyMap<string, Pot>; cakes?: ReadonlyMap<string, Cake> },
): string | null {
  const guess = d.guess as bigint;
  if (guess < 0n) return "a guess is zero or more: the program refuses a negative one (GuessOffGrid)";
  // A guess goes with answer 0 whatever the pot is: a pot with answers takes none (BadInstructionData), a guess pot takes answer 0 only.
  if (guess !== 0n && d.answer !== 0)
    return "a typed guess's entry is answer 0 only: the program refuses a guess on any other (AnswerOutOfRange)";
  const read = ctx.pots?.get(a.pot.address);
  if (read === undefined)
    return guess === 0n ? null : "a guess is trusted only on a pot the screen read as a typed guess's (no answers)";
  if (read.answerCount === 0 && d.answer !== 0)
    return "a typed guess's entry is answer 0 only: the program refuses any other (AnswerOutOfRange)";
  if (read.answerCount !== 0 && guess !== 0n)
    return "a join on a pot with answers carries no guess: the program refuses one (BadInstructionData)";
  const cake = read.answerCount === 0 ? ctx.cakes?.get(a.cake.address) : undefined;
  if (cake === undefined) return null;
  if (cake.format !== Format.Guess)
    return "this pot's Cake is not a typed guess's: the program takes no guess on it (BadInstructionData)";
  const grid = { min: cake.content.guessMin, max: cake.content.guessMax, step: cake.content.guessStep };
  return onGuessGrid(grid, guess)
    ? null
    : "the guess is not a point of the question's grid: the program refuses it (GuessOffGrid)";
}
