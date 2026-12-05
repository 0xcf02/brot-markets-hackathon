/**
 * Purpose: the shape of a pot question on DBC stamps (QUESTION-FORMATS-SPEC 1.0.5 sections 3.2, 6.0, 6.4 and 7.9; Sprint 50,
 *          question 68, "which of five curves graduates first"), the SDK's mirror of
 *          programs/brot-markets/src/instructions/pots/shape_stamps.rs: F4 on Meteora DBC curves, three to seven subjects and
 *          one answer each plus a last answer, "none", at most eight in all; each refusal with the program's error and in its
 *          order (the format, subjects of two sources, the counts and the answers, a subject field the pair does not read,
 *          an order set), then, once the opening's origin is known, `house_demo`: only the house opens it (`SourceNotPublic`,
 *          whatever the public sources say) and it names an operator key (`CakeContentInvalid`). `checkCurvesBirth` is
 *          `subjects.rs`'s arm for a curve at birth: its own `VirtualPool`, not graduated yet (`AnswerCertainAtBirth`).
 *          tests/sdk/rust-bodies-pinned-50.ts pins each body to the Rust source.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, after lane qp's fix round)
 */
import { Direction, SubjectSource, Format, type FormatsSection } from "../../idl/generated/types";
import { curveGraduated, readCurvePool } from "../chain/dbc";
import { refuse } from "../errors";
import type { PotAsk } from "../pot-ask";
import type { FetchedAccount } from "../quote";

/** The fewest and the most curves a question names (`STAMP_SUBJECTS`: eight answers with "none" counting). */
export const STAMP_SUBJECTS: readonly [number, number] = [3, 7];

/** `is_stamps`: whether the question's subjects are DBC curves (the first one decides; the shape holds the rest). */
export const isStampsAsk = (ask: Pick<PotAsk, "subjects">): boolean =>
  ask.subjects[0]?.source === SubjectSource.DbcGraduation;

/** `check_shape_stamps`: the question before any account is read; returns the subjects' one source. */
export function checkPotShapeStamps(ask: PotAsk, formats: FormatsSection): SubjectSource {
  const count = ask.subjects.length;
  // F4 is the only format on stamps.
  if (ask.format !== Format.MultipleChoice) refuse("CakeContentInvalid");
  if (ask.subjects.some((s) => s.source !== SubjectSource.DbcGraduation)) refuse("SubjectsNotComparable");
  // Three to seven curves and one more answer, "none".
  const [least, most] = STAMP_SUBJECTS;
  const within =
    count >= least && count <= most && count <= formats.maxSubjects && ask.answerCount <= formats.maxAnswers;
  if (!(within && count + 1 === ask.answerCount)) refuse("CakeContentInvalid");
  // A curve is read by its account: no field, group, direction or feed.
  const plain = ask.subjects.every(
    (s) => (s.field ?? 0) === 0 && (s.group ?? 0) === 0 && (s.direction ?? Direction.Above) === 0 && !s.feedIndex,
  );
  if (!plain) refuse("CakeContentInvalid");
  // "First" has one order.
  if (ask.orderDesc) refuse("CakeContentInvalid");
  return SubjectSource.DbcGraduation;
}

/** `house_demo`: only the house opens the pair, and it names an operator key. */
export function potStampHouseDemo(path: "paid" | "credit" | "house", operators: readonly string[] | undefined): void {
  if (path !== "house") refuse("SourceNotPublic");
  const zero = "11111111111111111111111111111111";
  if (!(operators ?? []).some((key) => key !== zero)) refuse("CakeContentInvalid");
}

/**
 * A curve at birth (`cake_curve_open`): the account passed for each subject is a DBC `VirtualPool` that has not graduated,
 * else the answer is certain (`AnswerCertainAtBirth`; any other owner is `ReaderWrongOwner`). A missing account is refused
 * (the program says `NotEnoughAccountKeys`).
 */
export function checkCurvesBirth(ask: PotAsk, curves: readonly (FetchedAccount | null)[] | undefined): void {
  ask.subjects.forEach((s, i) => {
    const at = curves?.[i];
    if (!at || at.address !== s.account) return refuse("MetricAccountMismatch");
    if (curveGraduated(readCurvePool(at.owner, at.data))) refuse("AnswerCertainAtBirth");
  });
}
