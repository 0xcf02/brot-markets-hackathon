/**
 * Purpose: the account the devnet build asks of the instructions R3 touches (QUESTION-FORMATS-SPEC 1.0.8 sections 5.3 and 7.9; Sprint 55's
 *          fix round): `LedgerRules`, read-only, as the fifth account of `admin_set_roles`, `admin_set_team`, `admin_transfer_admin` and
 *          `admin_accept_admin` (required: its absence is `NotEnoughAccountKeys`), and as the first trailing account of the four joins on
 *          an R3 campaign (a kind 19 campaign whose Cake carries `CAKE_FLAG_LEDGER`). `send` (./setup.ts) adds it to an instruction that
 *          lacks it, so the many callers of those instructions in this kit need no change; `send(w, ixs, { bare: true })` leaves
 *          every instruction as built, for a test of the refusal itself. The SDK's builders, which lane `qw` teaches the account, are the
 *          reference for what a client sends.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger; the fix round)
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { decode } from "./layouts";
import * as P from "./program";
import { CAKE } from "./structs-questions";
import type { Client } from "./setup";
import { CAMPAIGN } from "./structs";

const ROLE_FOUR: Set<number> = new Set([
  P.IX.ADMIN_SET_ROLES,
  P.IX.ADMIN_SET_TEAM,
  P.IX.ADMIN_TRANSFER_ADMIN,
  P.IX.ADMIN_ACCEPT_ADMIN,
]);
/** The four joins and the length of the account list the IDL gives each (a SOL campaign has no token tail). */
const JOINS = new Map<number, number>([
  [P.IX.USER_JOIN_CAMPAIGN, 11],
  [P.IX.SPONSOR_JOIN_CAMPAIGN, 12],
  [P.IX.SEEDER_JOIN_CAMPAIGN, 11],
  [P.IX.USER_JOIN_WITH_VOUCHER, 13],
]);
/** `CAKE_FLAG_LEDGER`: an R3 Cake. */
const LEDGER = 2;

type Svm = Client["svm"];

/** True when `campaign` is an R3 campaign: a kind 19 campaign whose metric account is a Cake with the ledger flag. */
function isR3(svm: Svm, campaign: Address): boolean {
  try {
    const account = svm.getAccount(campaign);
    if (!account.exists) return false;
    const c = decode(CAMPAIGN, account.data);
    if (c.kind !== P.ReaderKind.CakeAnswer) return false;
    const cake = svm.getAccount(c.metric_account as Address);
    return cake.exists && ((decode(CAKE, cake.data).flags as number) & LEDGER) !== 0;
  } catch {
    // A slot test puts any account there (a v1 campaign, a stranger's): not an R3 campaign, so nothing is added.
    return false;
  }
}

/** `ixs` with `LedgerRules` appended to each instruction of the two groups above that lacks it. */
export async function withLedgerRules(svm: Svm, ixs: Instruction[]): Promise<Instruction[]> {
  const rules = { address: await P.ledgerRulesPda(), role: AccountRole.READONLY };
  return ixs.map((i) => {
    const accounts = i.accounts ?? [];
    const code = i.data?.[0];
    if (i.programAddress !== P.PROGRAM_ID || code === undefined) return i;
    if (ROLE_FOUR.has(code) && accounts.length === 4) return { ...i, accounts: [...accounts, rules] };
    if (JOINS.get(code) === accounts.length && isR3(svm, accounts[2]!.address)) {
      return { ...i, accounts: [...accounts, rules] };
    }
    return i;
  });
}
