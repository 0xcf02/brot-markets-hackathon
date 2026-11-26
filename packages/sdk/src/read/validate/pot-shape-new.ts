/**
 * Purpose: the shape of a pot question of Sprint 51's four formats, the SDK's mirror of programs/brot-markets/src/instructions/
 *          pots/{shape_new,shape_values}.rs (QUESTION-FORMATS-SPEC 1.0.6 sections 6.0 and 6.8 to 6.11): F8 a race, F9 when, F10 how
 *          many, F11 a ranking. The closed list of (format, source) pairs and the subjects each takes, the answers each pair
 *          holds, the compact content's values against the pair (one question has one encoding) and the subjects' fields, each
 *          refusal with the program's error and in its order: a ranking over two subjects is F3's (`DegenerateQuestion`), the
 *          subjects of two sources (`SubjectsNotComparable`), any pair this build does not read, the counts and the answers
 *          (`CakeContentInvalid`), the values, the subjects' fields. tests/sdk/contract-pot-new.test.ts pins each body to the
 *          Rust source (tests/sdk/rust-bodies-pinned-51.ts) and tests/sdk/pot-new-open-parity.test.ts runs each refusal on the
 *          binary.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { Format, SubjectSource, type CakeContentArgs, type FormatsSection } from "../../idl/generated/types";
import { refuse } from "../errors";
import { POT_VALUES, type PotAsk, type PotSubjectAsk } from "../pot-ask";
import { CAKE_LIMITS } from "./cake-create";

/** The fewest answers a pot holds (`POT_MIN_ANSWERS`). */
const MIN_ANSWERS = 3;
/** The most a percent target or a minimum change may be, in bps (a rise of 100 times: `shape_values::BPS_MAX`). */
export const BPS_MAX = 1_000_000n;
const WHOLE = 10_000n;
const I128_MAX = (1n << 127n) - 1n;
const U64_MAX = (1n << 64n) - 1n;

/** Whether `format` is one of Sprint 51's four (`shape_new::is_new`). */
export const isNewPotFormat = (format: Format): boolean =>
  format === Format.Race || format === Format.When || format === Format.HowMany || format === Format.Ranking;

/** Whether the pair names its subjects after the opening: DBC curves (`shape_new::on_stamps`). */
export const onStamps = (source: SubjectSource): boolean => source === SubjectSource.DbcGraduation;

/** `pair_limits`: the subjects a pair takes as `[least, most]`; any other pair is `CakeContentInvalid`. */
export function newPairLimits(format: Format, source: SubjectSource): [number, number] {
  const price = source === SubjectSource.PythPrice;
  const stamps = source === SubjectSource.DbcGraduation;
  if (format === Format.Race && (price || stamps)) return [2, 4];
  if (format === Format.When && (source === SubjectSource.Clock || stamps)) return [1, 1];
  if (format === Format.HowMany && (price || stamps)) return [1, 10];
  if (format === Format.Ranking && price) return [3, 3];
  return refuse("CakeContentInvalid");
}

/** `answers_for`: a race has one answer a subject and "none"; a ranking six; F9 and F10 the ranges its values name. */
export const newAnswersFor = (format: Format, count: number, asked: number): number =>
  format === Format.Race ? count + 1 : format === Format.Ranking ? 6 : asked;

/** `counts_ok`: the counts against the pair and the formats section (`CakeContentInvalid`). */
export function newCountsOk(
  [format, count, asked]: [Format, number, number],
  [least, most]: [number, number],
  formats: FormatsSection,
): void {
  const within =
    count >= least &&
    count <= most &&
    count <= formats.maxSubjects &&
    newAnswersFor(format, count, asked) === asked &&
    asked >= MIN_ANSWERS &&
    asked <= 8 &&
    asked <= formats.maxAnswers;
  if (!within) refuse("CakeContentInvalid");
}

const zero = (values: readonly bigint[]) => values.every((v) => v === 0n);
/** Strictly increasing, every one in `least..=most` (`rising_in`). */
const risingIn = (values: readonly bigint[], least: bigint, most: bigint) =>
  values.every((v) => v >= least && v <= most) && values.every((v, i) => i === 0 || values[i - 1]! < v);

const compact = (ask: PotAsk): bigint[] =>
  [...(ask.values ?? []), ...Array<bigint>(POT_VALUES).fill(0n)].slice(0, POT_VALUES);

/** F8's targets (`shape_values::race`). */
function race(values: readonly bigint[], stamps: boolean, count: number, used: readonly PotSubjectAsk[]): boolean {
  const [targets, rest] = [values.slice(0, count), values.slice(count)];
  if (stamps) return zero(targets) && zero(rest);
  const percent = used[0]?.field === 1;
  const each = targets.every((t, i) => {
    const down = percent && used[i]?.direction === 1;
    return t > 0n && t <= (down ? WHOLE - 1n : I128_MAX);
  });
  const capped = !percent || targets.every((t) => t <= BPS_MAX);
  return each && capped && zero(rest);
}

/** F9's boundaries and its Clock target (`shape_values::when`). */
function when(ask: PotAsk, source: SubjectSource, values: readonly bigint[], used: readonly PotSubjectAsk[]): boolean {
  const k = Math.max(ask.answerCount - 2, 0);
  const [bounds, rest] = [values.slice(0, Math.min(k, 7)), values.slice(Math.min(k, 7))];
  const before = bounds.length > 0 && bounds[bounds.length - 1]! < ask.deadlineAt;
  const [slot, epoch] = [ask.epochStart ?? 0n, ask.epochEnd ?? 0n];
  const field = used[0]?.field ?? 0;
  const n = values[7] ?? 0n;
  const named =
    source === SubjectSource.Clock && field === 0
      ? n > 0n && n <= U64_MAX && slot === 0n
      : source === SubjectSource.Clock
        ? slot > 0n && n === 0n
        : slot === 0n && n === 0n;
  const mid = rest.slice(0, Math.max(rest.length - 1, 0));
  return risingIn(bounds, 1n, I128_MAX) && before && zero(mid) && named && epoch === 0n;
}

/** F10's edges and its minimum change (`shape_values::how_many`). */
function howMany(ask: PotAsk, values: readonly bigint[], stamps: boolean, count: number): boolean {
  const asked = ask.answerCount;
  const [edges, rest] = [
    values.slice(0, Math.min(Math.max(asked - 1, 0), 7)),
    values.slice(Math.min(Math.max(asked - 1, 0), 7)),
  ];
  const m = values[7] ?? I128_MAX;
  const cap = stamps ? 0n : ask.orderDesc ? WHOLE - 1n : BPS_MAX;
  const mid = rest.slice(0, Math.max(rest.length - 1, 0));
  const epochs = (ask.epochStart ?? 0n) === 0n && (ask.epochEnd ?? 0n) === 0n;
  return risingIn(edges, 1n, BigInt(count)) && zero(mid) && m >= 0n && m <= cap && epochs;
}

/** `shape_values::check`: the values the question names, against the pair. */
export function checkNewValues(ask: PotAsk, source: SubjectSource, used: readonly PotSubjectAsk[]): void {
  const values = compact(ask);
  const stamps = onStamps(source);
  const noEpochs = (ask.epochStart ?? 0n) === 0n && (ask.epochEnd ?? 0n) === 0n;
  const ok =
    ask.format === Format.Race
      ? race(values, stamps, used.length, used) && noEpochs
      : ask.format === Format.When
        ? when(ask, source, values, used)
        : ask.format === Format.HowMany
          ? howMany(ask, values, stamps, used.length)
          : zero(values) && noEpochs;
  if (!ok) refuse("CakeContentInvalid");
}

/** `shape_values::subject_fields`: no field, group or direction its pair does not read, and only a price names a feed. */
export function checkNewSubjectFields(format: Format, source: SubjectSource, used: readonly PotSubjectAsk[]): void {
  const first = used[0]?.field ?? 0;
  const price = source === SubjectSource.PythPrice;
  const clock = source === SubjectSource.Clock;
  const each = (s: PotSubjectAsk) => {
    const field = s.field ?? 0;
    const fieldOk =
      format === Format.Race && price
        ? field <= 1 && field === first
        : format === Format.When && clock
          ? field <= 1
          : field === 0;
    const directionOk = format === Format.Race && price ? (s.direction ?? 0) <= 1 : (s.direction ?? 0) === 0;
    return fieldOk && directionOk && (s.group ?? 0) === 0 && (price || (s.feedIndex ?? 0) === 0);
  };
  if (!(used.every(each) && (price || clock || onStamps(source)))) refuse("CakeContentInvalid");
}

/** `shape_new::check_shape`: the question before any account is read; returns the subjects' one source. */
export function checkNewShape(ask: PotAsk, formats: FormatsSection): SubjectSource {
  const count = ask.subjects.length;
  if (ask.format === Format.Ranking && count === 2) refuse("DegenerateQuestion");
  if (count > 10) refuse("CakeContentInvalid");
  const source = ask.subjects[0]?.source ?? SubjectSource.PythPrice;
  if (ask.subjects.some((s) => s.source !== source)) refuse("SubjectsNotComparable");
  const limits = newPairLimits(ask.format, source);
  newCountsOk([ask.format, count, ask.answerCount], limits, formats);
  checkNewValues(ask, source, ask.subjects);
  checkNewSubjectFields(ask.format, source, ask.subjects);
  return source;
}

/** `shape_new::check_fields`: the expanded content's order flag (only F10 and F11 take one) and the deadline's grid. */
export function checkNewFields(format: Format, c: CakeContentArgs): void {
  const ranked = format === Format.HowMany || format === Format.Ranking;
  if (c.orderDesc && !ranked) refuse("CakeContentInvalid");
  const grid = CAKE_LIMITS.questionGridSecs;
  if (((BigInt(c.deadlineAt) % grid) + grid) % grid !== 0n) refuse("CakeContentInvalid");
}
