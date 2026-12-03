/**
 * Purpose: the signed-bytes summary of R3's instructions (QUESTION-FORMATS-SPEC 1.0.8 sections 4.4, 5.1 and 8.3; Sprint 55): `admin_set_ledger` (79)
 *          and `ledger_post` (62) in words from their bytes, the accounts they take after their listed ones (none), `LedgerRules` at its PDA in the
 *          slot the program loads it from, and the one extra read-only account the four role instructions take in a build that has R3 (the same PDA,
 *          [PROP 4]; on devnet a role instruction WITHOUT it is no longer trusted, the fix round's step one of the fifth account). The words of an R3 Cake's creation are ./summary-cake-ledger.ts's. The devnet build's instructions only (./summary-cluster.ts).
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * What each says it does is what the bytes make it do and nothing else: a post says the rule, the slots, the totals in the Cake's subject order, the
 * crossing and the data hash, and that the program checks the post against the Cake only; whether the numbers are the ledger's is for anyone to check by
 * running Brot's published count again. Nothing leaves a poster's wallet but the network fee; the admin's first call pays the account's rent, kept.
 */
import { AccountRole, type Address } from "@solana/kit";

import type { Cake } from "../idl/generated/accounts";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { bytesToHex } from "../read/bytes";
import { formatSol, formatUtc } from "../read/format";
import { LEDGER_RULE_NAMES, ledgerNamesProgram } from "../read/ledger";
import { ledgerRulesPdaSync, ruleHashText } from "./summary-cake-ledger";
import { cakeOwnerKind } from "./summary-cake";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;

export { ruleHashText };
export const LEDGER_INSTRUCTIONS: readonly B[] = [B.LedgerPost, B.AdminSetLedger];
/** The four role instructions, which take `LedgerRules` as an optional trailing read-only account in a build that has R3 [PROP 4]. */
export const ROLE_INSTRUCTIONS: readonly B[] = [
  B.AdminSetRoles,
  B.AdminSetTeam,
  B.AdminTransferAdmin,
  B.AdminAcceptAdmin,
];

/** `LedgerRules`' rent at the runtime's default rate, (192 + 128) × 6,960 lamports: 2,227,200, paid by the admin on the first call and kept. */
export const DEFAULT_LEDGER_RULES_RENT = (BigInt(ACCOUNT_LEN_QUESTIONS.ledgerRules) + 128n) * 6_960n;

const WRONG_RULES =
  'the ledger rules account is not the program\'s (`["ledger_rules"]`): the program refuses it (PdaMismatch)';

/** Why the accounts after one of these instructions' own are not what it takes; `undefined` for any other instruction. */
export function ledgerExtras(
  type: B,
  a: Slots,
  extra: readonly Meta[],
  ctx: { cluster?: "devnet" | "mainnet" },
): string | null | undefined {
  if (ROLE_INSTRUCTIONS.includes(type)) {
    if (extra.length === 0)
      return ctx.cluster === "devnet"
        ? 'it does not carry the ledger rules (`["ledger_rules"]`) a devnet build reads, so the program would skip its check that no key it sets is the ledger poster'
        : undefined;
    if (ctx.cluster !== "devnet")
      return "it carries an account only a build that has R3 reads, and the summary was not told the cluster is devnet";
    const rules =
      extra.length === 1 && extra[0]!.address === ledgerRulesPdaSync() && extra[0]!.role === AccountRole.READONLY;
    return rules
      ? null
      : 'it may carry one account after its listed ones: the ledger rules (`["ledger_rules"]`), read-only';
  }
  if (!LEDGER_INSTRUCTIONS.includes(type)) return undefined;
  if (extra.length > 0) return "it carries accounts the instruction does not take";
  if (a.ledgerRules?.address !== ledgerRulesPdaSync()) return WRONG_RULES;
  if (type === B.LedgerPost && cakeOwnerKind(a) !== "campaign")
    return "the Cake is not the campaign's (`cake`) of the owner it names: an R3 question is a kind 19 campaign's";
  return null;
}

/** The words of `ledger_post`. */
export function describeLedgerPost(
  a: Slots,
  d: Record<string, any>,
  ctx: { cakes?: ReadonlyMap<string, Pick<Cake, "subjects" | "subjectCount">> } = {},
) {
  // A by-program rule's total belongs to a program: said by program for a Cake the screen read, so a swapped pair shows (a sum's has no program).
  const cake = ctx.cakes?.get(a.cake.address);
  const named = (i: number) => {
    const s = cake?.subjects[i];
    return s !== undefined && i < cake!.subjectCount && ledgerNamesProgram(s.field) ? ` (${s.account})` : "";
  };
  const totals = (d.totals as bigint[]).map((t, i) => `subject ${i}${named(i)}: ${t}`).join(", ");
  const crossing = d.crossed
    ? `the running total reached the line at slot ${d.crossingSlot}, block time ${formatUtc(d.crossingTime)} (a join from that time on is returned whole if the answer is YES)`
    : "no crossing";
  return {
    text: `As the poster ${a.poster.address}, post the count of the Cake ${a.cake.address} (campaign ${a.owner.address}) once: rule ${ruleHashText(d.ruleHash)} over slots ${d.fromSlot} to ${d.toSlot}, totals in the Cake's subject order (${totals}), ${crossing}; the rows file's SHA-256 is ${bytesToHex(Uint8Array.from(d.dataHash))}. The program checks the post against the Cake only: its rule, its range, that the totals fit the rule and that a crossing agrees with the total; whether the numbers are the ledger's is for anyone to check by running Brot's published count again`,
    lamports: 0n,
  };
}

/** The words of `admin_set_ledger`. */
export function describeSetLedger(a: Slots, d: Record<string, any>) {
  const poster =
    d.ledgerPoster === "11111111111111111111111111111111" ? "none (nothing can be posted)" : d.ledgerPoster;
  const rules = (d.ruleAllowlist as { hash: Uint8Array }[])
    .map(
      (r, i) => `slot ${i} ${LEDGER_RULE_NAMES[i]}: ${r.hash.every((b) => b === 0) ? "empty" : ruleHashText(r.hash)}`,
    )
    .join("; ");
  return {
    text: `As the admin ${a.admin.address}, set the ledger rules: the poster ${poster}; the allowlist (a question's rule must be the hash in its own slot): ${rules}; it takes effect at once, with no delay, for every question not yet posted; the first call creates the account ${a.ledgerRules.address}, which ${a.admin.address} pays at most ${formatSol(DEFAULT_LEDGER_RULES_RENT)} SOL for and keeps`,
    lamports: DEFAULT_LEDGER_RULES_RENT,
  };
}

/** What a role instruction adds to its words when it carries `LedgerRules`. */
export const rolesTailText = (extra: readonly Meta[]): string =>
  extra.length === 1 ? "; the program also reads the ledger rules, read-only, to refuse a key that is the poster" : "";
