/**
 * Purpose: `cake_create`'s R3 arm (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 6.2, 6.3 and 8.3; Sprint 55, questions 107, 108, 112 and 121): the shape of
 *          a Cake whose subjects are the ledger (source 13) with the rule slot in `field`, the content each rule reads, and each subject at birth
 *          (`LedgerRules` first in the tail, set and holding the Cake's `rule_hash` in that slot; then, for the by-program rules, the program's
 *          account, which must not be one the rule credits nothing). Mirrors programs/brot-markets/src/instructions/cakes/ledger_shape.rs (`asks`,
 *          `units`, `one_rule`, `pair_ok`, `baskets`, `check_shape`, `check_fields`) and ledger_birth.rs (`rule_allowed`, `credited`, `at_birth`);
 *          tests/sdk/rust-bodies-pinned-55b.ts pins each Rust body.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * In the program's order, each refusal its own error: the counts (`CakeContentInvalid`), every subject a ledger subject (`SubjectsNotComparable`),
 * one rule on all, the closed list of (format, rule, subject count) pairs, the baskets, then the content (an order, a line or a gap by rule, no
 * mint, no epochs, a rule hash: `CakeContentInvalid`; a line or gap past `u64::MAX`: `AnswerCertainAtBirth`; the deadline on the 300 s grid), then at
 * birth: `LedgerRules` set with the Cake's hash in the subject's slot (`LedgerRuleNotAllowed`), each program account (`NotEnoughAccountKeys`),
 * the excluded list (`AnswerImpossibleAtBirth`).
 */
import type { Address } from "@solana/kit";

import { Format, SubjectSource } from "../../idl/generated/types";
import type { RawAccount } from "../accounts";
import type { CakeQuestion, StoredSubject } from "../cake-key";
import { refuse } from "../errors";
import { ledgerAllows, ledgerExcluded, ledgerNamesProgram, LEDGER_RULE, loadLedgerRules } from "../ledger";
import { NotEnoughAccountKeys } from "./missing-accounts";

const ZERO = "11111111111111111111111111111111";
const U64_MAX = (1n << 64n) - 1n;
const need = (holds: boolean, error: "CakeContentInvalid" | "SubjectsNotComparable" = "CakeContentInvalid") => {
  if (!holds) refuse(error);
};

/** `ledger_shape::asks`: the first subject names the ledger (source 13). */
export const cakeAsksLedger = (q: Pick<CakeQuestion, "subjects">): boolean =>
  q.subjects[0]?.source === SubjectSource.Ledger;

/**
 * `ledger_shape::check_shape`: the question before any account is read; returns the one rule's slot. A duel names one program on each side (107); F2
 * names one subject on rule 0, 2 or 3 (112, 108, 121); any other pair, a direction or a feed index is `CakeContentInvalid`.
 */
export function checkLedgerShape(q: CakeQuestion, maxSubjects: number): number {
  const used = q.subjects;
  // `counts_ok`: two answers, one subject to the formats section's limit (the Cake holds ten).
  need((q.answerCount ?? 2) === 2 && used.length !== 0 && used.length <= Math.min(maxSubjects, 10));
  // `units` and `one_rule`.
  need(
    used.every((s) => s.source === SubjectSource.Ledger),
    "SubjectsNotComparable",
  );
  const slot = used[0]!.field ?? 0;
  need(used.every((s) => (s.field ?? 0) === slot));
  // `pair_ok`: the closed list.
  const duel = q.format === Format.Duel && slot === LEDGER_RULE.byProgram && used.length === 2;
  const over =
    q.format === Format.OverUnder &&
    used.length === 1 &&
    (slot === LEDGER_RULE.burnedFees || slot === LEDGER_RULE.lead || slot === LEDGER_RULE.transactions);
  need(duel || over);
  // `baskets`: one subject on each side of a duel, one in group 0 for F2, no feed named (a direction is not an argument of the builder).
  const side = (g: number) => used.filter((s) => (s.group ?? 0) === g).length;
  const groups = q.format === Format.Duel ? side(0) === 1 && side(1) === 1 : side(0) === 1;
  need(groups && used.every((s) => (s.feedIndex ?? 0) === 0));
  return slot;
}

/**
 * `ledger_shape::check_fields`: the content a rule reads. Rules 1 and 2 reach YES by a gap of at least one and take no line; rules 0 and 3 by a
 * line of at least one and take no gap; no mint, no epochs, a rule hash; F2 has no order. A line or a gap past `u64::MAX` is a certain NO.
 */
export function checkLedgerFields(q: CakeQuestion, slot: number): void {
  const [line, gap] = [q.line ?? 0n, q.minGap ?? 0n];
  const byGap = ledgerNamesProgram(slot);
  const bounds = byGap ? line === 0n && gap >= 1n : line >= 1n && gap === 0n;
  const mintZero = q.mint === undefined || q.mint === ZERO;
  const ruleSet = (q.ruleHash ?? new Uint8Array(32)).some((b) => b !== 0);
  const orderOk = q.format === Format.Duel || !q.orderDesc;
  need(orderOk && bounds && mintZero && ruleSet && (q.epochStart ?? 0n) === 0n && (q.epochEnd ?? 0n) === 0n);
  if ((byGap ? gap : line) > U64_MAX) refuse("AnswerCertainAtBirth");
  // `deadline_on_grid`
  need(((q.deadlineAt % 300n) + 300n) % 300n === 0n);
}

/**
 * `ledger_birth::at_birth`: `rules` is the account `cake_create` passes first in the tail (`null` for one that does not exist); then the
 * subjects, each with the program it names (rules 1 and 2: its `pool`, an address nothing is read from) or a zero account. Returns the subjects the
 * Cake stores. Every subject's baseline is zero at the creating slot (the post's `from_slot`).
 */
export function ledgerSubjectsAtBirth(
  q: CakeQuestion,
  slot: number,
  rules: RawAccount | null,
  stored: readonly StoredSubject[],
): StoredSubject[] {
  const loaded = loadLedgerRules(rules);
  if (!ledgerAllows(loaded, slot, q.ruleHash ?? new Uint8Array(32))) refuse("LedgerRuleNotAllowed");
  return q.subjects.map((s, i) => {
    // A rule that names no program stores a zero account (the program passes none).
    if (!ledgerNamesProgram(s.field ?? 0)) return { ...stored[i]!, field: s.field ?? 0, account: ZERO as Address };
    if (s.pool === undefined) throw new NotEnoughAccountKeys();
    if (ledgerExcluded(s.pool)) refuse("AnswerImpossibleAtBirth");
    return { ...stored[i]!, field: s.field ?? 0, account: s.pool };
  });
}
