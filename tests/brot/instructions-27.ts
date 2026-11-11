/**
 * Purpose: the kit's hand-written layouts and builders of Sprint 27's four instructions (V5-PROGRAM-SPEC sections 4.2,
 *          5.6 and 5.8), the independent oracle tests/brot/idl.test.ts holds to the IDL and tests/sdk/builders.test.ts
 *          holds the SDK's builders to, byte for byte: `seeder_join_campaign` (40), `voucher_load` (41),
 *          `user_join_with_voucher` (42) and `voucher_reclaim` (43), with their accounts in the order of
 *          programs/brot-markets/src/instructions/interface.rs.
 * Version: 0.1.1 (Sprint 26: `voucher_reclaim` with the config at 2 and the fee vault at 3, spec 1.0.5)
 * Sprint:  27 (seeders, USD at entry and vouchers; out of the scaffold's stub table); 26
 */
import { type Address, type TransactionSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import { encode, type Layout } from "./layouts";
import * as P from "./program";

/** `SeederJoinArgs`, 33 bytes. */
export const SEEDER_JOIN_ARGS: Layout = [
  ["side", "u8"],
  ["usd", "u64"],
  ["max_lamports", "u64"],
  ["min_return_bps", "u32"],
  ["expected_entry_total", "u64"],
  ["expected_params_version", "u32"],
];
/** `VoucherLoadArgs`, 49 bytes: the currency appended (Sprint 29). */
export const VOUCHER_LOAD_ARGS: Layout = [
  ["baker", "pubkey"],
  ["lamports", "u64"],
  ["nonce", "u64"],
  ["currency", "u8"],
];
/** `JoinWithVoucherArgs`, 21 bytes. */
export const JOIN_WITH_VOUCHER_ARGS: Layout = [
  ["side", "u8"],
  ["min_return_bps", "u32"],
  ["expected_entry_total", "u64"],
  ["max_turbo_lamports", "u64"],
];

/** What a join signs besides its amount, and the slots a test may point elsewhere. */
export type JoinTerms = {
  side: number;
  minReturnBps?: number;
  expectedEntryTotal?: bigint;
  joinIndex?: number;
  solUsd?: Address;
};

/** The slots every join shares, `user_join_campaign`'s first seven and its SOL/USD account. */
async function joinSlots(baker: TransactionSigner, campaign: Address, metric: Address, t: JoinTerms) {
  const accounts = [signer(baker, true), ro(await P.configPda()), rw(campaign), rw(await P.vaultPda(campaign))];
  accounts.push(rw(await P.entryPda(campaign, baker.address)), ro(metric));
  accounts.push(rw(await P.joinPda(campaign, baker.address, t.joinIndex ?? 0)), ro(t.solUsd ?? P.SOL_USD_ACCOUNT));
  return accounts;
}

export type SeederTerms = JoinTerms & { usd: bigint; maxLamports: bigint; expectedParamsVersion?: number };

/** `seeder_join_campaign`: the seeder signs and pays; the SOL/USD account prices its US$. */
export async function seederJoinIx(seeder: TransactionSigner, campaign: Address, metric: Address, t: SeederTerms) {
  const args = encode(SEEDER_JOIN_ARGS, {
    side: t.side,
    usd: t.usd,
    max_lamports: t.maxLamports,
    min_return_bps: t.minReturnBps ?? 0,
    expected_entry_total: t.expectedEntryTotal ?? 0n,
    expected_params_version: t.expectedParamsVersion ?? 0,
  });
  const accounts = await joinSlots(seeder, campaign, metric, t);
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  return ix(accounts, data(P.IX.SEEDER_JOIN_CAMPAIGN, args));
}

/** `voucher_load`: the loader signs, funds `lamports` and pays the rent of `baker`'s voucher `nonce`. */
export async function voucherLoadIx(loader: TransactionSigner, baker: Address, lamports: bigint, nonce: bigint) {
  const args = encode(VOUCHER_LOAD_ARGS, { baker, lamports, nonce });
  const accounts = [signer(loader, true), ro(await P.configPda()), rw(await P.voucherPda(baker, nonce))];
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  return ix(accounts, data(P.IX.VOUCHER_LOAD, args));
}

export type VoucherJoinTerms = JoinTerms & { nonce: bigint; loader: Address; maxTurboLamports?: bigint };

/** `user_join_with_voucher`: the baker signs; its voucher `nonce` and that voucher's loader follow the SOL/USD slot. */
export async function joinWithVoucherIx(
  baker: TransactionSigner,
  campaign: Address,
  metric: Address,
  t: VoucherJoinTerms,
) {
  const args = encode(JOIN_WITH_VOUCHER_ARGS, {
    side: t.side,
    min_return_bps: t.minReturnBps ?? 0,
    expected_entry_total: t.expectedEntryTotal ?? 0n,
    max_turbo_lamports: t.maxTurboLamports ?? 0n,
  });
  const accounts = await joinSlots(baker, campaign, metric, t);
  accounts.push(rw(await P.voucherPda(baker.address, t.nonce)), rw(t.loader));
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  return ix(accounts, data(P.IX.USER_JOIN_WITH_VOUCHER, args));
}

/** `voucher_reclaim`: no signer and no arguments; the voucher, its loader and the fee vault are writable, the
 * config read (Sprint 26). */
export async function voucherReclaimIx(voucher: Address, loader: Address) {
  const slots = [rw(voucher), rw(loader), ro(await P.configPda()), rw(await P.feeVaultPda())];
  return ix([...slots, ...eventSlots()], data(P.IX.VOUCHER_RECLAIM));
}
