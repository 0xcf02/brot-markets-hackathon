/**
 * Purpose: R3's builders (QUESTION-FORMATS-SPEC 1.0.8 sections 4.4, 5.1 and 8.3; Sprint 55), built by the Codama client from the Shank IDL:
 *          `admin_set_ledger` (79), `ledger_post` (62) and the deadline's Clock record of an R3 Cake (`cake_record` `what` 1, which takes NO account
 *          after its four listed slots), and the one trailing, read-only account the four role instructions take in a build that has R3 (`admin_set_roles`,
 *          `admin_set_team`, `admin_transfer_admin`, `admin_accept_admin`: `LedgerRules` at `["ledger_rules"]`, so they refuse the key they set when it is the
 *          poster, `RoleOverlap`). The devnet build's instructions only (read/clusters.ts).
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * A builder checks nothing a program rule decides (A-10): the shape of what it is given (an allowlist of at most four 32-byte hashes, totals of at
 * most two, 32-byte hashes), the PDAs derived here. [PROP 4, changed by Ronaldo 2026-12-03] How the SDK knows the build has R3: the role builders take a
 * REQUIRED `cluster`; given "devnet" (whose build compiles `ledger-post`) they append `LedgerRules`, given "mainnet" they build the four accounts exactly.
 * The devnet program requires the account (`NotEnoughAccountKeys` without it). The four joins take it too, first after their listed slots, on an R3 campaign
 * only (`withLedgerJoin`, `r3`); a campaign that is not R3 takes none.
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getAdminSetLedgerInstruction,
  getCakeRecordInstruction,
  getLedgerPostInstruction,
} from "../../idl/generated/instructions";
import { clusterHasInstruction, type Cluster } from "../../read/clusters";
import { LEDGER_ALLOWLIST_LEN } from "../../read/ledger";
import { configAddress } from "../../read/pdas";
import { cakeAddress, ledgerRulesAddress } from "../../read/pdas-questions";
import type { LedgerPostArgs } from "../../read/validate/ledger-post";
import { CAKE_MAX_SUBJECTS, subjectMask } from "./cake-record";
import { withAccounts } from "./token-tail";

const ZERO = "11111111111111111111111111111111" as Address;
const HASH = 32;

/**
 * `admin_set_ledger`: the admin names the poster (zero, or `undefined`, unsets it: nothing is posted) and the rule allowlist, slot 0 `burned_fees`, 1
 * `burned_fees_by_program`, 2 `burned_fees_lead`, 3 `transactions` (a missing or zero slot is empty). The first call creates `LedgerRules`, the admin
 * paying its rent; every later one overwrites it, with no delay.
 */
export async function buildAdminSetLedger(a: {
  admin: TransactionSigner;
  poster?: Address;
  allowlist: readonly Uint8Array[];
}): Promise<Instruction> {
  if (a.allowlist.length > LEDGER_ALLOWLIST_LEN)
    throw new RangeError(`the allowlist holds ${LEDGER_ALLOWLIST_LEN} rules`);
  if (a.allowlist.some((h) => h.length !== HASH)) throw new RangeError("a rule hash is 32 bytes");
  const ruleAllowlist = Array.from({ length: LEDGER_ALLOWLIST_LEN }, (_, i) => ({
    hash: a.allowlist[i] ?? new Uint8Array(HASH),
  }));
  return getAdminSetLedgerInstruction({
    admin: a.admin,
    config: await configAddress(),
    ledgerRules: await ledgerRulesAddress(),
    ledgerPoster: a.poster ?? ZERO,
    ruleAllowlist,
  });
}

/**
 * `ledger_post`: the poster signs; one total per subject in the Cake's subject order (the second zero on a one-subject Cake), the exact slot range,
 * the crossing if it crossed, and the SHA-256 of the published rows. `owner` is the kind 19 campaign; its Cake lies at `["cake", campaign]`.
 */
export async function buildLedgerPost(a: {
  poster: TransactionSigner;
  owner: Address;
  args: LedgerPostArgs;
}): Promise<Instruction> {
  const { args } = a;
  if (args.ruleHash.length !== HASH || args.dataHash.length !== HASH)
    throw new RangeError("a rule hash and a data hash are 32 bytes");
  return getLedgerPostInstruction({
    poster: a.poster,
    ledgerRules: await ledgerRulesAddress(),
    cake: await cakeAddress(a.owner),
    owner: a.owner,
    ruleHash: args.ruleHash,
    fromSlot: args.fromSlot,
    toSlot: args.toSlot,
    totals: [...args.totals],
    crossed: args.crossed,
    crossingSlot: args.crossingSlot,
    crossingTime: args.crossingTime,
    dataHash: args.dataHash,
  });
}

/**
 * An R3 Cake's deadline Clock record (`cake_record` `what` 1, `record_ledger.rs`): every subject named in ONE record (`RecordIncomplete` for any
 * other), NO account after the listed slots, inside `[deadline_at, deadline_at + counter_grace_secs)` and once. It fixes the end of the counted range
 * (`to_slot` is the slot of this record) and writes no measure: the post does.
 */
export async function buildLedgerClockRecord(a: { owner: Address; subjectCount: number }): Promise<Instruction> {
  if (!Number.isInteger(a.subjectCount) || a.subjectCount < 1 || a.subjectCount > CAKE_MAX_SUBJECTS)
    throw new RangeError(`a Cake reads 1 to ${CAKE_MAX_SUBJECTS} subjects`);
  return getCakeRecordInstruction({
    cake: await cakeAddress(a.owner),
    owner: a.owner,
    what: 1,
    subjects: subjectMask(Array.from({ length: a.subjectCount }, (_, i) => i)),
    at: 0n,
  });
}

/**
 * The accounts a role instruction appends in a build that has R3 (module documentation): `LedgerRules`, read-only; none for a cluster without
 * `LedgerPost` (mainnet).
 */
export async function ledgerRulesTail(cluster: Cluster) {
  return clusterHasInstruction(cluster, "LedgerPost")
    ? [{ address: await ledgerRulesAddress(), role: AccountRole.READONLY }]
    : [];
}

/** `ix` with R3's trailing account when `cluster` has R3. */
export const withLedgerRules = async (ix: Instruction, cluster: Cluster): Promise<Instruction> =>
  withAccounts(ix, await ledgerRulesTail(cluster));

/**
 * The first trailing account of a join on an R3 campaign (a kind 19 campaign whose Cake carries the ledger flag), Sprint 55's fix round:
 * `LedgerRules`, read-only, AFTER the instruction's listed slots and BEFORE a USDC campaign's token tail; the program refuses the poster there
 * (`OperatorCannotJoin`). `ix` itself for a campaign that is not R3, which takes no extra account. The four join builders call it with their `r3`.
 */
export async function withLedgerJoin(ix: Instruction, r3: boolean | undefined): Promise<Instruction> {
  return r3 ? withAccounts(ix, [{ address: await ledgerRulesAddress(), role: AccountRole.READONLY }]) : ix;
}
