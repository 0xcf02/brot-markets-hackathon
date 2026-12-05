/**
 * Purpose: an R3 Cake's creation in words (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4 and 8.3; Sprint 55, questions 107, 108, 112 and 121): what each
 *          ledger subject counts, the question's line or gap, the rule and its hash, the range Brot counts and who posts; and the shape of its tail:
 *          `LedgerRules` first, read-only, then each by-program subject's program in subject order. Split from ./summary-cake-question.ts (200 lines).
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 */
import type { Address } from "@solana/kit";

import { Format, SubjectSource } from "../idl/generated/types";
import { formatSol, formatUtc } from "../read/format";
import { bytesToHex } from "../read/bytes";
import { SEEDS_QUESTIONS } from "../read/constants-questions";
import { LEDGER_RULE, LEDGER_RULE_HASHES, LEDGER_RULE_NAMES, ledgerNamesProgram } from "../read/ledger";
import { findPdaSync } from "./summary-vault";

type Meta = { address: Address };
type Subject = { source: number; group: number; field?: number };

/** `["ledger_rules"]`, derived here without the network (the summary is synchronous). */
export const ledgerRulesPdaSync = (): Address | null =>
  findPdaSync([Uint8Array.from(SEEDS_QUESTIONS.ledgerRules, (c) => c.charCodeAt(0))]);

/** Where `ledger_post`'s `crossed` byte and its 32-byte data hash lie in its data (the discriminator, the rule hash, two slots, two totals). */
const CROSSED_AT = 1 + 32 + 8 + 8 + 32;
const DATA_HASH_AT = CROSSED_AT + 1 + 8 + 8;

/** `ledger_post_rules::well_formed` from the bytes: a crossed flag of 0 or 1 and a data hash that is not zero (`BadInstructionData`). */
export function ledgerPostFormProblem(data: ArrayLike<number> | undefined): string | null {
  if (data === undefined) return null;
  const hash = Array.from({ length: 32 }, (_, i) => data[DATA_HASH_AT + i] ?? 0);
  if ((data[CROSSED_AT] ?? 0) > 1 || hash.every((b) => b === 0))
    return "the program refuses these arguments: the crossed flag is 0 or 1 and the rows' hash is not zero (BadInstructionData)";
  return null;
}

/** A rule hash in words: the rule this SDK knows it as, or that it does not. */
export const ruleHashText = (hash: Uint8Array | readonly number[]): string => {
  const hex = bytesToHex(Uint8Array.from(hash));
  const at = LEDGER_RULE_HASHES.indexOf(hex);
  return at < 0 ? `${hex} (a rule this SDK does not know)` : `${hex} (${LEDGER_RULE_NAMES[at]})`;
};

/** Whether a creation's first subject is the ledger. */
export const isLedgerCreation = (subjects: readonly Subject[]): boolean => subjects[0]?.source === SubjectSource.Ledger;

const WHAT = [
  "the base fees burned by successful transactions (failed ones are left out)",
  "the base fees burned by successful transactions credited to",
  "the lead in those fees of",
  "the successful transactions that are not simple votes",
] as const;

/** The creation's subjects in words; `programs` are the accounts after `LedgerRules`, in subject order. */
export function ledgerSubjectsText(
  d: Record<string, any>,
  subjects: readonly Subject[],
  programs: readonly Meta[],
): string {
  let at = 0;
  return subjects
    .map((s) => {
      const slot = s.field ?? 0;
      const what = WHAT[slot] ?? `rule slot ${slot}`;
      const named = ledgerNamesProgram(slot) ? ` ${programs[at++]?.address ?? "a missing program"}` : "";
      const over = slot === LEDGER_RULE.lead ? " over the largest other program's" : "";
      const side = d.format === Format.Duel ? ` (side ${s.group === 0 ? "A" : "B"})` : "";
      return `${what}${named}${over}${side}`;
    })
    .join(", ");
}

/** The question in words: the line or gap, the rule and its hash, the range, and who posts. */
export function ledgerQuestionText(d: Record<string, any>, slot: number): string {
  const c = d.content;
  const hash = bytesToHex(Uint8Array.from(c.ruleHash));
  // The rule is named by its HASH, never by the slot the subjects name: a hash this SDK does not know is told as unknown, not as a known rule's name.
  const at = LEDGER_RULE_HASHES.indexOf(hash);
  const counted =
    at < 0
      ? `counted by Brot by ${ruleHashText(c.ruleHash)}`
      : `counted by Brot by the published rule ${LEDGER_RULE_NAMES[at]} (hash ${hash}), which anyone can run again`;
  const shape =
    d.format === Format.Duel
      ? `YES when side ${c.orderDesc ? "B" : "A"} is ahead of side ${c.orderDesc ? "A" : "B"} by at least ${c.minGap} lamports (a tie or a short lead is NO)`
      : slot === LEDGER_RULE.lead
        ? `YES when the lead reaches ${c.minGap} lamports`
        : slot === LEDGER_RULE.transactions
          ? `Above or Below ${c.line} transactions (Above at or over it)`
          : `Above or Below ${formatSol(c.line)} SOL of burned fees (Above at or over it)`;
  return `${shape}, ${counted}, over the slots from this Cake's creation to the deadline's own record, posted by the key the ledger rules name; deadline ${formatUtc(c.deadlineAt)}, in ${c.currency === 1 ? "USDC" : "SOL"}; the review window is at least 24 hours (a team key may end it earlier by confirming the result)`;
}
