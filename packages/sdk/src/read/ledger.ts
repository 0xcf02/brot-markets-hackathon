/**
 * Purpose: R3's constants and its one account on the client (QUESTION-FORMATS-SPEC 1.0.8 sections 4.4, 5.3 and 8.3; Sprint 55, questions 107,
 *          108, 112 and 121): the four rules' slots on `LedgerRules`' allowlist [PROP 1: positional], the four rule hashes of
 *          services/ledger-count's README (a test holds them to the service's own `rule-hash`), the eleven programs a by-program rule credits
 *          nothing, the 24-hour review floor, and `LedgerRules` read as the program reads it (`state/ledger_rules.rs`: `poster`, `allows`;
 *          `ledger_birth::rule_allowed`). Mirrors programs/brot-markets/src/instructions/cakes/{ledger_shape,ledger_excluded,ledger_birth}.rs.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * The program holds hashes only: which rule a hash is, is the SLOT its subjects name in `field`, and a Cake's `rule_hash` must equal the
 * allowlist's hash in that slot, at its creation and again at its post. The hashes below are the commit's; the admin sets the allowlist from the
 * merged commit's README, never from a branch, and any byte of the hashed code changes all four.
 */
import type { Address } from "@solana/kit";

import { getAddressEncoder } from "@solana/kit";
import type { LedgerRules } from "../idl/generated/accounts";
import { decodeLedgerRules } from "./accounts-questions";
import { allZero, bytesEqual, hexToBytes } from "./bytes";
import type { RawAccount } from "./accounts";
import { PROGRAM_ID } from "./constants";
import { refuse } from "./errors";
import { QUESTION_CONSTANTS } from "./questions-constants";

/** `LEDGER_ALLOWLIST_LEN`: the rules `LedgerRules` holds. */
export const LEDGER_ALLOWLIST_LEN = QUESTION_CONSTANTS.LEDGER_ALLOWLIST_LEN;

/** The rule slots (`ledger_shape.rs`, [PROP 1]): a subject's `field` on a ledger Cake. */
export const LEDGER_RULE = { burnedFees: 0, byProgram: 1, lead: 2, transactions: 3 } as const;
export type LedgerRuleSlot = (typeof LEDGER_RULE)[keyof typeof LEDGER_RULE];

/** The rule files' names (`services/ledger-count/rules/<name>.json`), in slot order. */
export const LEDGER_RULE_NAMES = ["burned_fees", "burned_fees_by_program", "burned_fees_lead", "transactions"] as const;

/** The four `rule_hash` values (services/ledger-count/README.md), in slot order; tests/sdk/ledger-rules.test.ts holds them to the service. */
export const LEDGER_RULE_HASHES: readonly string[] = [
  "7a5fde11621a4fa23efa0a23cb731a4ff10e5fc2774c6ffa15a2229fde27b792",
  "fcbb1213ab41e9b07a79cbeb0463491d49d539f9cc6982d32c89f50fccfc1fc5",
  "fb1366391953761b3fee8579ba1416480b60978d26b05bd5f53290821d24679a",
  "4a960bc742d39bf6d5716d6e893a8a28de123b19518e0d15957254d2697adf2d",
];

/** The hash of rule `slot` as the 32 bytes a Cake's content and a post hold. */
export const ledgerRuleHash = (slot: number): Uint8Array => hexToBytes(LEDGER_RULE_HASHES[slot] ?? "00".repeat(32));

/** `ledger_shape::names_program`: rules 1 and 2 name one program per subject (its address, passed after the listed slots). */
export const ledgerNamesProgram = (slot: number): boolean =>
  slot === LEDGER_RULE.byProgram || slot === LEDGER_RULE.lead;

/** The programs the by-program rules credit nothing (`ledger_excluded.rs`; the rule files' `excluded_programs`). */
export const LEDGER_EXCLUDED_PROGRAMS: readonly string[] = [
  "ComputeBudget111111111111111111111111111111",
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EhKWBVaAVQTXa",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Vote111111111111111111111111111111111111111",
  "Ed25519SigVerify111111111111111111111111111",
  "KeccakSecp256k11111111111111111111111111111",
  "Secp256r1SigVerify1111111111111111111111111",
];
/** `is_excluded`. */
export const ledgerExcluded = (program: string): boolean => LEDGER_EXCLUDED_PROGRAMS.includes(program);

/** The cluster's genesis hash, which every count's `summary.json` carries (`genesis_hash`) and its `verify --rpc` checks against the node. */
export const GENESIS_HASHES = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
} as const;

/** `R3_REVIEW_MIN_SECS`: an R3 question's review is at least 24 hours (section 5.3, Q-11 [FD 2026-11-16]). */
export const R3_REVIEW_MIN_SECS = QUESTION_CONSTANTS.R3_REVIEW_MIN_SECS;

const ZERO = "11111111111111111111111111111111";

/** `LedgerRules::poster`: the one key that signs `ledger_post`, or `null` while none is set (a zero key names nobody). */
export function ledgerPoster(rules: Pick<LedgerRules, "set" | "ledgerPoster">): Address | null {
  const named = !allZero(getAddressEncoder().encode(rules.ledgerPoster));
  return rules.set && named && rules.ledgerPoster !== ZERO ? rules.ledgerPoster : null;
}

/** `LedgerRules::allows`: `hash` (never zero) is the allowlist's rule in `slot`, and a poster is set. */
export function ledgerAllows(
  rules: Pick<LedgerRules, "set" | "ruleAllowlist">,
  slot: number,
  hash: Uint8Array,
): boolean {
  const listed = rules.ruleAllowlist[slot];
  return rules.set && !allZero(hash) && listed !== undefined && bytesEqual(Uint8Array.from(listed.hash), hash);
}

/**
 * `ledger_birth::rule_allowed`'s read of the account `cake_create` passes first in an R3 tail: one the program does not own (never created,
 * `null` here) is `LedgerRuleNotAllowed`, then the generic loader's `WrongLength`, `WrongTag` and `WrongLayoutVersion`. The PDA address is the
 * caller's to tie (`ledgerRulesAddress`): `PdaMismatch` for any other.
 */
export function loadLedgerRules(account: RawAccount | null): LedgerRules {
  if (account === null || account.owner !== PROGRAM_ID) refuse("LedgerRuleNotAllowed");
  return decodeLedgerRules(account);
}
