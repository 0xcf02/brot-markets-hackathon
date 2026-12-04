/**
 * Purpose: `cake_create`'s counter arm (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.3 and 7.9; Sprint 54, questions 56, 61 and 62): the shape
 *          of a kind 19 duel on counter subjects (a DAMM v2 pool's four counters, a CLMM pool's two totals, a Kamino vault's three, sources 6,
 *          8 and 11), the content's own fields, and each subject at birth, with the baseline it reads. Mirrors
 *          programs/brot-markets/src/instructions/cakes/counters.rs (`asks`, `units`, `format_ok`, `baskets`, `fields_ok`, `operated`,
 *          `check_shape`, `check_fields`) and counters_birth.rs (`floor_set`, `same_mint`, `at_birth`, `baseline_bits`). The pot's own shape
 *          is ./pot-shape-counters.ts. tests/sdk/rust-bodies-pinned-55.ts pins each Rust body.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 *
 * In `cake_create`'s order, each refusal its own error: the counts (`CakeContentInvalid`), every subject a counter source
 * (`SubjectsNotComparable`; source 7 stays closed, `CakeContentInvalid`), the format (a duel; F2 on one counter is kind 11's,
 * `DegenerateQuestion`), the baskets (one to five a side), each subject's field and its named feed or direction, the operator key
 * (a counter duel is the house's, so it names one: `CakeContentInvalid`); then the content (no line, gap, rule or epochs, the mint set,
 * the deadline on the grid); then each subject at birth: the source's floor (`SubjectBelowFloor`), the pool's own rows
 * (../chain/counters.ts) and the mint it counts in (`SubjectsNotComparable`).
 */
import type { Address } from "@solana/kit";

import { Format, SubjectSource, type FormatsSection } from "../../idl/generated/types";
import type { CakeQuestion, StoredSubject } from "../cake-key";
import { recordBit } from "../cake";
import { counterAtBirth, counterLastField, isCounterSource } from "../chain/counters";
import { refuse } from "../errors";

/** `shape::GROUP_MAX`: the most subjects a duel's basket holds. */
const GROUP_MAX = 5;
const ZERO = "11111111111111111111111111111111";
const need = (holds: boolean, error: "CakeContentInvalid" | "SubjectsNotComparable" = "CakeContentInvalid") => {
  if (!holds) refuse(error);
};

/** `counters::asks`: the first subject names a counter source (source 7, the closed older AMM, included: `units` refuses it). */
export const cakeAsksCounters = (q: Pick<CakeQuestion, "subjects">): boolean => {
  const first = q.subjects[0]?.source;
  return isCounterSource(first ?? -1) || first === SubjectSource.AmmLockedLp;
};

/** `counters::check_shape`: the question before any account is read (module documentation); returns the first subject's source. */
export function checkCounterShape(
  q: CakeQuestion,
  maxSubjects: number,
  operators: readonly (string | Address)[] | undefined,
): SubjectSource {
  const used = q.subjects;
  // `counts_ok`: two answers, one subject to the formats section's limit (the Cake holds ten).
  need((q.answerCount ?? 2) === 2 && used.length !== 0 && used.length <= Math.min(maxSubjects, 10));
  // `units`: source 7 stays closed (`not_locked`), then every subject a counter.
  need(!used.some((s) => s.source === SubjectSource.AmmLockedLp));
  need(
    used.every((s) => isCounterSource(s.source)),
    "SubjectsNotComparable",
  );
  // `format_ok`: F2 on one counter is kind 11's question; any other format but a duel is not asked of counters.
  if (q.format === Format.OverUnder && used.length === 1) refuse("DegenerateQuestion");
  need(q.format === Format.Duel);
  // `baskets`: one to five a side, no subject outside groups 0 and 1.
  const side = (g: number) => used.filter((s) => (s.group ?? 0) === g).length;
  need(
    side(0) >= 1 && side(0) <= GROUP_MAX && side(1) >= 1 && side(1) <= GROUP_MAX && side(0) + side(1) === used.length,
  );
  // `fields_ok`: the source's own fields, no feed named (a direction is not an argument of `buildCakeCreate`).
  need(used.every((s) => (s.field ?? 0) <= counterLastField(s.source) && (s.feedIndex ?? 0) === 0));
  // `operated`: a counter duel is a house demonstration, so it names an operator key.
  need((operators ?? []).some((k) => k !== ZERO));
  return used[0]!.source;
}

/** `counters::check_fields`: the content a counter duel holds (no line, gap, rule or epochs, the mint set) and the deadline on the 300 s grid. */
export function checkCounterFields(q: CakeQuestion): void {
  const zeroRule = (q.ruleHash ?? new Uint8Array(32)).every((b) => b === 0);
  need(
    (q.line ?? 0n) === 0n &&
      (q.minGap ?? 0n) === 0n &&
      zeroRule &&
      (q.epochStart ?? 0n) === 0n &&
      (q.epochEnd ?? 0n) === 0n &&
      q.mint !== undefined &&
      q.mint !== ZERO,
  );
  // `deadline_on_grid`
  need(((q.deadlineAt % 300n) + 300n) % 300n === 0n);
}

/**
 * `counters_birth::at_birth`: each subject in order, its floor set in the formats section (`SubjectBelowFloor`), its pool read (the
 * rows of ../chain/counters.ts) and counting in the question's mint (`SubjectsNotComparable`): a kind 19 Cake names it (`mint`), a pot
 * has none, so every subject must count in the first subject's. The stored subjects carry the field, and `baselines` the value each
 * counter holds now (also `birth_values`). A pool that does not exist is read as an account no program owns (`ReaderWrongOwner`).
 */
export function counterSubjectsAtBirth(
  q: { subjects: readonly { source: number; field?: number }[]; deadlineAt: bigint; mint?: string },
  formats: FormatsSection,
  pools: readonly ({ owner: string; data: Uint8Array } | null)[],
  stored: readonly StoredSubject[],
): { subjects: StoredSubject[]; baselines: bigint[] } {
  const baselines: bigint[] = [];
  let reference = q.mint;
  const subjects = q.subjects.map((s, i) => {
    if ((formats.subjectFloorsUsd[s.source] ?? 0n) === 0n) refuse("SubjectBelowFloor");
    const pool = pools[i];
    const read = counterAtBirth(
      s.source,
      pool?.owner ?? "",
      pool?.data ?? new Uint8Array(),
      s.field ?? 0,
      q.deadlineAt,
    );
    reference ??= read.mint;
    if (read.mint !== reference) refuse("SubjectsNotComparable");
    baselines.push(read.value);
    return { ...stored[i]!, field: s.field ?? 0 };
  });
  return { subjects, baselines };
}

/** `counters_birth::baseline_bits`: the `recorded` bits of the baselines written at birth (bit `2 × subject`). */
export const counterBaselineBits = (count: number): number =>
  Array.from({ length: count }, (_, i) => recordBit(i, "baseline")).reduce((a, b) => (a | b) >>> 0, 0);
