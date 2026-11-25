/**
 * Purpose: a pot question's shape and fields, the SDK's mirror of programs/brot-markets/src/instructions/pots/shape.rs
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 6.0 and 6.4), each refusal with the program's error and in its
 *          order: two subjects are a duel (`DegenerateQuestion`), the subjects of two sources (`SubjectsNotComparable`),
 *          any (format, source) pair this build does not read (`CakeContentInvalid`), the counts against the pair and the
 *          formats section (`CakeContentInvalid`), a subject field the pair does not read, and, on the expanded content,
 *          a value the format does not read, epochs, and a deadline off the 300 s grid. tests/sdk/contract-pot-open.test.ts
 *          pins each body to the Rust source.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot in the SDK)
 *
 * [PROP, lane qp's] This build's one pair is F4 (multiple choice) on Pyth prices: three to eight subjects, one answer
 * each, no "none"; every other pair is its own sprint's (50 to 54).
 */
import { Direction, Format, SubjectSource, type CakeContentArgs, type FormatsSection } from "../../idl/generated/types";
import { refuse } from "../errors";
import type { PotAsk } from "../pot-ask";
import { CAKE_LIMITS } from "./cake-create";

/** The fewest answers a pot holds (`POT_MIN_ANSWERS`). */
export const POT_MIN_ANSWERS = 3;

/** `pair_limits`: the subjects (and answers, one each) a pair takes as `[min, max]`; any other pair is refused. */
export function potPairLimits(format: Format, source: SubjectSource): [number, number] {
  if (format === Format.MultipleChoice && source === SubjectSource.PythPrice) return [POT_MIN_ANSWERS, 8];
  return refuse("CakeContentInvalid");
}

/** `check_shape`: the question before any account is read; returns the subjects' one source. */
export function checkPotShape(ask: PotAsk, formats: FormatsSection): SubjectSource {
  const count = ask.subjects.length;
  if (ask.format === Format.MultipleChoice && count === 2) refuse("DegenerateQuestion");
  if (count > 10) refuse("CakeContentInvalid");
  const source = ask.subjects[0]?.source ?? SubjectSource.PythPrice;
  if (ask.subjects.some((s) => s.source !== source)) refuse("SubjectsNotComparable");
  const [min, max] = potPairLimits(ask.format, source);
  const within = count >= min && count <= max && count <= formats.maxSubjects && ask.answerCount <= formats.maxAnswers;
  if (!within || ask.answerCount !== count) refuse("CakeContentInvalid");
  const price = source === SubjectSource.PythPrice;
  const plain = ask.subjects.every(
    (s) =>
      (s.field ?? 0) === 0 && (s.group ?? 0) === 0 && (s.direction ?? Direction.Above) === 0 && (price || !s.feedIndex),
  );
  if (!plain) refuse("CakeContentInvalid");
  return source;
}

/** `check_fields`: the expanded content against the format, then the deadline's grid. */
export function checkPotFields(format: Format, c: CakeContentArgs): void {
  const read = [...c.bounds, ...c.targets, c.threshold, c.guessMin, c.guessMax, c.guessStep];
  const none = format !== Format.MultipleChoice || read.every((v) => BigInt(v) === 0n);
  if (!none || BigInt(c.epochStart) !== 0n || BigInt(c.epochEnd) !== 0n) refuse("CakeContentInvalid");
  const grid = CAKE_LIMITS.questionGridSecs;
  if (((BigInt(c.deadlineAt) % grid) + grid) % grid !== 0n) refuse("CakeContentInvalid");
}
