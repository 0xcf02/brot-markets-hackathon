/**
 * Purpose: a pot question's shape and fields, the SDK's mirror of programs/brot-markets/src/instructions/pots/shape.rs
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 6.0 and 6.4), each refusal with the program's error and in its
 *          order: two subjects are a duel (`DegenerateQuestion`), the subjects of two sources (`SubjectsNotComparable`),
 *          any (format, source) pair this build does not read (`CakeContentInvalid`), the counts against the pair and the
 *          formats section (`CakeContentInvalid`), a subject field the pair does not read, and, on the expanded content,
 *          a value the format does not read, epochs, and a deadline off the 300 s grid. tests/sdk/contract-pot-open.test.ts
 *          pins each body to the Rust source.
 * Version: 0.2.0 (Sprint 50: F5, `potRangesOk`, `potEpochsOk`; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK); 50
 *
 * [PROP, lane qp's] This build's pairs are F4 (multiple choice) on Pyth prices, three to eight subjects, one answer each,
 * no "none", and (Sprint 50) F5 (ranges) on a Pyth price or the Clock, one subject and one more answer than bounds; every
 * other pair is its own sprint's (51 to 54).
 */
import { Direction, Format, SubjectSource, type CakeContentArgs, type FormatsSection } from "../../idl/generated/types";
import { refuse } from "../errors";
import { POT_VALUES, type PotAsk } from "../pot-ask";
import { CAKE_LIMITS } from "./cake-create";
import { checkGuessShape, isGuessAsk } from "./pot-shape-guess";
import { checkPotShapeCounters, potAsksCounters } from "./pot-shape-counters";
import { checkNewFields, checkNewShape, isNewPotFormat } from "./pot-shape-new";

/** The fewest answers a pot holds (`POT_MIN_ANSWERS`). */
export const POT_MIN_ANSWERS = 3;

/**
 * `pair_open`: the (format, source) pairs this build decides: F4 on a Pyth price, and (Sprint 50) F5 on a Pyth price or the
 * Clock; any other is `CakeContentInvalid` until its sprint reads it.
 */
export function potPairOpen(format: Format, source: SubjectSource): void {
  const known =
    (format === Format.MultipleChoice && source === SubjectSource.PythPrice) ||
    (format === Format.Ranges && (source === SubjectSource.PythPrice || source === SubjectSource.Clock));
  if (!known) refuse("CakeContentInvalid");
}

/**
 * `pair_limits`: the subjects a pair takes as `[min, max]`: F4 three to eight, one answer each; F5 exactly one (its
 * answers are its bounds' ranges, `potRangesOk`). Any other pair is refused.
 */
export function potPairLimits(format: Format, source: SubjectSource): [number, number] {
  potPairOpen(format, source);
  return format === Format.Ranges ? [1, 1] : [POT_MIN_ANSWERS, 8];
}

/**
 * `ranges_ok` (section 6.5): two to seven bounds, strictly increasing and above zero, in the compact content's first
 * values, every other value zero, and one more answer than bounds, three to eight (`CakeContentInvalid`). A range
 * includes its lower bound and excludes its upper one.
 */
export function potRangesOk(ask: PotAsk, formats: FormatsSection): void {
  const answers = ask.answerCount;
  const bounds = Math.max(0, answers - 1);
  const values = [...(ask.values ?? []), ...Array<bigint>(POT_VALUES).fill(0n)].slice(0, POT_VALUES);
  const used = values.slice(0, bounds);
  const rest = values.slice(bounds);
  const rising = used.every((v, i) => i === 0 || used[i - 1]! < v);
  const positive = used.length > 0 && used[0]! > 0n;
  const sized = answers >= POT_MIN_ANSWERS && answers <= 8 && answers <= formats.maxAnswers;
  if (!(sized && rising && positive && rest.every((v) => v === 0n))) refuse("CakeContentInvalid");
}

/**
 * `epochs_ok` (section 6.5): a price names no epoch; a Clock question names the epoch E it measures and E + 1, whose start
 * makes the value final. Whether E is the next epoch is the opening's own check.
 */
export function potEpochsOk(source: SubjectSource, ask: PotAsk): void {
  const [start, end] = [ask.epochStart ?? 0n, ask.epochEnd ?? 0n];
  const ok = source === SubjectSource.Clock ? start > 0n && start + 1n === end : start === 0n && end === 0n;
  if (!ok) refuse("CakeContentInvalid");
}

/** `check_shape`: the question before any account is read; returns the subjects' one source. */
export function checkPotShape(ask: PotAsk, formats: FormatsSection): SubjectSource {
  // Sprint 51: a race, when, how many and a ranking have their own shape (`shape_new.rs`, ./pot-shape-new.ts).
  if (isGuessAsk(ask)) return checkGuessShape(ask, formats);
  // Sprint 54: F4 and F11 on counters (`shape_counters.rs`, ./pot-shape-counters.ts), before the four formats' own shape.
  if (potAsksCounters(ask)) return checkPotShapeCounters(ask, formats);
  if (isNewPotFormat(ask.format)) return checkNewShape(ask, formats);
  const count = ask.subjects.length;
  if (ask.format === Format.MultipleChoice && count === 2) refuse("DegenerateQuestion");
  if (count > 10) refuse("CakeContentInvalid");
  const source = ask.subjects[0]?.source ?? SubjectSource.PythPrice;
  if (ask.subjects.some((s) => s.source !== source)) refuse("SubjectsNotComparable");
  const [min, max] = potPairLimits(ask.format, source);
  if (ask.format === Format.Ranges) {
    potRangesOk(ask, formats);
    potEpochsOk(source, ask);
  }
  // F5 has one subject however many ranges: its answers were checked above; F4 one answer per subject.
  const answers = ask.format === Format.Ranges ? count : ask.answerCount;
  const within = count >= min && count <= max && count <= formats.maxSubjects && answers <= formats.maxAnswers;
  if (!within || answers !== count) refuse("CakeContentInvalid");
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
  // Sprint 52: a guess takes the new formats' field check (`opening_new::check_fields`: its grid values are the shape's).
  if (isNewPotFormat(format) || format === Format.Guess) return checkNewFields(format, c);
  const read = [...c.bounds, ...c.targets, c.threshold, c.guessMin, c.guessMax, c.guessStep];
  const none = format !== Format.MultipleChoice || read.every((v) => BigInt(v) === 0n);
  // F5 reads bounds and nothing else: neither a threshold nor an order; it may name epochs (a Clock question).
  const ranges = format === Format.Ranges;
  const epochs = ranges || (BigInt(c.epochStart) === 0n && BigInt(c.epochEnd) === 0n);
  const plain = !ranges || (!c.orderDesc && BigInt(c.threshold) === 0n);
  if (!(none && epochs && plain)) refuse("CakeContentInvalid");
  const grid = CAKE_LIMITS.questionGridSecs;
  if (((BigInt(c.deadlineAt) % grid) + grid) % grid !== 0n) refuse("CakeContentInvalid");
}
