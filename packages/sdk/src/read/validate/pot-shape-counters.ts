/**
 * Purpose: the shape of a pot question on counters (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 6.0, 6.4 and 6.11; Sprint 54, questions 67, 70
 *          and 100), the SDK's mirror of programs/brot-markets/src/instructions/pots/shape_counters.rs: F4, "which of three to seven pools
 *          (or vaults) earns the most", with a last answer "none grew", and F11, "the order of three pools by what they earned", on a DAMM
 *          v2 pool's or a CLMM pool's fee counters or a Kamino vault's cumulative fees (sources 6, 8 and 11). F7 on a counter (question 81)
 *          is ./pot-shape-guess.ts's. The pair opens only as a house demonstration that names an operator key (`potHouseDemo`, called
 *          by ./pot-open.ts). F5, F8, F9 and F10 on counters are NOT built (each needs the counters read at every join). Each refusal with the
 *          program's error and in its order. tests/sdk/rust-bodies-pinned-55.ts pins each Rust body.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 *
 * In order: a subject that is no counter source (`SubjectsNotComparable`; source 7, `CakeContentInvalid`), a format this build does not decide
 * on counters, two pools (`DegenerateQuestion`: a duel is kind 19's), the counts (`CakeContentInvalid`; F4 three to seven subjects and one
 * more answer, F11 three subjects and its six orders, within the formats section's limits), the values (none read, no epochs, the order the
 * format reads) and a subject's field, group, direction or feed.
 */
import { Direction, Format, SubjectSource, type FormatsSection } from "../../idl/generated/types";
import { counterLastField, isCounterSource } from "../chain/counters";
import { refuse } from "../errors";
import { POT_VALUES, type PotAsk } from "../pot-ask";

const need = (holds: boolean) => {
  if (!holds) refuse("CakeContentInvalid");
};

/** `shape_counters::asks`: the question's first subject names a counter source (source 7, the closed older AMM, included: `units` refuses it). */
export const potAsksCounters = (ask: Pick<PotAsk, "subjects">): boolean => {
  const first = ask.subjects[0]?.source;
  return isCounterSource(first ?? -1) || first === SubjectSource.AmmLockedLp;
};

/** `shape_counters::on_counters`: F4 and F11 by `asks`, F7 by its source (the one subject a guess names). */
export const potOnCounters = (ask: Pick<PotAsk, "subjects" | "format">, source: SubjectSource): boolean =>
  potAsksCounters(ask) || (ask.format === Format.Guess && isCounterSource(source));

/** `shape_counters::check_shape`: the question before any account is read; returns the first subject's source. */
export function checkPotShapeCounters(ask: PotAsk, formats: FormatsSection): SubjectSource {
  const used = ask.subjects;
  const count = used.length;
  // `units`: source 7 stays closed (`CakeContentInvalid`), then every subject a counter (`SubjectsNotComparable`).
  need(!used.some((s) => s.source === SubjectSource.AmmLockedLp));
  if (!used.every((s) => isCounterSource(s.source))) refuse("SubjectsNotComparable");
  // `format_ok`: F4 and F11 are the formats this build decides on counters.
  need(ask.format === Format.MultipleChoice || ask.format === Format.Ranking);
  // `not_a_duel`: two pools are a duel, which kind 19 asks.
  if (count === 2) refuse("DegenerateQuestion");
  // `counts_ok`: F11 three subjects and six answers; F4 three to seven and one more answer, "none grew".
  const held =
    ask.format === Format.Ranking
      ? count === 3 && ask.answerCount === 6
      : count >= 3 && count <= 7 && count + 1 === ask.answerCount;
  need(held && count <= formats.maxSubjects && ask.answerCount <= formats.maxAnswers);
  // `values_ok`: no value, no epoch, and the order the format reads (F4 asks "the most"; F11 either).
  const values = [...(ask.values ?? []), ...Array<bigint>(POT_VALUES).fill(0n)].slice(0, POT_VALUES);
  const none = values.every((v) => v === 0n) && (ask.epochStart ?? 0n) === 0n && (ask.epochEnd ?? 0n) === 0n;
  need(none && (ask.format === Format.Ranking || !ask.orderDesc));
  // `fields_ok`: a subject's field is its source's, in the first basket, with no direction or feed.
  need(
    used.every(
      (s) =>
        (s.field ?? 0) <= counterLastField(s.source) &&
        (s.group ?? 0) === 0 &&
        (s.direction ?? Direction.Above) === 0 &&
        (s.feedIndex ?? 0) === 0,
    ),
  );
  return used[0]!.source;
}
