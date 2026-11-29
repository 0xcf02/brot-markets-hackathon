/**
 * Purpose: the shape of an F7 guess question, the SDK's mirror of programs/brot-markets/src/instructions/pots/shape_guess.rs
 *          (QUESTION-FORMATS-SPEC 1.0.6 sections 4.1, 6.0 and 6.7; Sprint 52): one subject on a Pyth price (question 79, SOL/USD's
 *          close; 81's source (a house DAMM v2 pool's LP fees, the catalogue and the inventory) stays closed until Sprint 53), no answers (`answer_count` 0), the grid the first three values name
 *          (`guess_min`, `guess_max`, `guess_step`: `0 <= min < max`, `step > 0` dividing the width, at least two points, at most 2^20, `max` an `i64`), every
 *          other value zero, no epochs, no order, and a subject field the pair does not read: each refusal `CakeContentInvalid`
 *          (`SubjectsNotComparable` for subjects of two sources), in the program's order. The grid's point count is `./pot-guess-grid.ts`'s; the claimed
 *          radius is `../math/pot-guess.ts`'s (`rightGuessRadius`). tests/sdk/rust-bodies-pinned-52.ts pins the Rust bodies (tests/sdk/contract-mirrors.test.ts).
 * Version: 0.1.1 (Sprint 53: the 64-bit bound on `max`; 0.1.0)
 * Sprint:  52 (lane qw)
 */
import { Format, SubjectSource, type FormatsSection } from "../../idl/generated/types";
import { refuse } from "../errors";
import { POT_VALUES, type PotAsk } from "../pot-ask";
import { GUESS_MAX_POINTS, guessPoints } from "./pot-guess-grid";

/** Whether `ask` is a typed guess (`is_guess`). */
export const isGuessAsk = (ask: Pick<PotAsk, "format">): boolean => ask.format === Format.Guess;

/** The largest `i64`: a Pyth price is one, so a guess grid's largest point must be (`i64::MAX`). */
const I64_MAX = 9_223_372_036_854_775_807n;

const need = (holds: boolean) => {
  if (!holds) refuse("CakeContentInvalid");
};

/** `check_shape`: the guess question before any account is read; returns its subject's source. */
export function checkGuessShape(ask: PotAsk, formats: FormatsSection): SubjectSource {
  const count = ask.subjects.length;
  // X0.9 pot_guess_counts
  need(count === 1 && ask.answerCount === 0 && formats.maxSubjects >= 1);
  const source = ask.subjects[0]!.source;
  // X0.9 pot_guess_pair
  need(source === SubjectSource.PythPrice);
  const values = [...(ask.values ?? []), ...Array<bigint>(POT_VALUES).fill(0n)].slice(0, POT_VALUES);
  const [min, max, step, ...rest] = values as [bigint, bigint, bigint, ...bigint[]];
  // X0.9 pot_guess_grid, pot_guess_points (a grid has at most 2^20 points)
  const points = guessPoints({ min, max, step });
  need(points !== null && points <= GUESS_MAX_POINTS && rest.every((v) => v === 0n));
  // X0.9 pot_guess_narrow (its largest point is an i64, as a price is; `min >= 0` holds, so every point is)
  need(max <= I64_MAX);
  const noEpochs = (ask.epochStart ?? 0n) === 0n && (ask.epochEnd ?? 0n) === 0n;
  const plain = ask.subjects.every((s) => (s.field ?? 0) === 0 && (s.group ?? 0) === 0 && (s.direction ?? 0) === 0);
  // X0.9 pot_guess_fields
  need(noEpochs && plain && !ask.orderDesc);
  return source;
}
