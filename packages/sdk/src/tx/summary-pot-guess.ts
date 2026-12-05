/**
 * Purpose: what the signed-bytes summary trusts of a pot join's typed guess (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52's fix round,
 *          Sprint 53's red team L5, split out of ./summary-pot.ts): the program (`join_core.rs`, `join_slots.rs`, `join_guess.rs`) takes a
 *          guess only on a typed guess's pot, on answer 0, on the question's grid, and never negative; a pot with answers takes none
 *          (`BadInstructionData`). So a nonzero guess is trusted only on a pot the screen read as a guess's with answer 0, and, once the
 *          pot's Cake was read too, only on its grid; a zero guess is the plain join's. The bytes name no pot, so nothing is trusted
 *          that the screen did not read. A refusal here is a sentence the page can show; the program refuses the same bytes with its own
 *          error.
 *          Since the fix round the join's Cake slot is held to the pot's own seat (`["pot_cake", pot]`, the address `pot_open` stores:
 *          `CakeMismatch` first in `join_core.rs`), for every pot join: a stranger's account there skipped the grid check, another
 *          pot's Cake passed it on the wrong grid (red team L3).
 * Version: 0.2.0
 * Sprint:  53 (lane qw, the delta red team L5; the fix round)
 */
import type { Cake, Pot } from "../idl/generated/accounts";
import { Format } from "../idl/generated/types";
import { onGuessGrid } from "../read/validate/pot-guess-grid";
import { cakeSeat } from "./summary-pot-settle";

type Slots = Record<string, { address: string }>;

/** Why a join's guess is not what the program takes, or `null`. */
export function joinGuessProblem(
  d: Record<string, any>,
  a: Slots,
  ctx: { pots?: ReadonlyMap<string, Pot>; cakes?: ReadonlyMap<string, Cake> },
): string | null {
  const seat = cakeSeat(a.pot.address);
  if (a.cake.address !== seat)
    return `this join's Cake is not the pot's own (${seat ?? "none derivable"}): the program refuses it (CakeMismatch)`;
  const guess = d.guess as bigint;
  if (guess < 0n)
    return "a guess is zero or more: the program refuses a negative one (GuessOffGrid on a typed guess's pot, BadInstructionData on a pot with answers, AnswerOutOfRange first when the answer is not one the pot takes)";
  const read = ctx.pots?.get(a.pot.address);
  // The program checks the answer before the guess (`answer_in_range`, then `no_guess`): a guess pot takes answer 0 only.
  if (read === undefined) {
    if (guess === 0n) return null;
    return d.answer !== 0
      ? "a guess goes with answer 0 only: the program refuses a guess on any other (AnswerOutOfRange on a typed guess's pot, BadInstructionData on a pot with answers)"
      : "a guess is trusted only on a pot the screen read as a typed guess's (no answers)";
  }
  if (read.answerCount === 0 ? d.answer !== 0 : d.answer >= read.answerCount)
    return "the answer is not one the pot takes (a typed guess's pot takes answer 0): the program refuses it (AnswerOutOfRange)";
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
