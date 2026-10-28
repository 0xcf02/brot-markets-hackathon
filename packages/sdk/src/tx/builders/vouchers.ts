/**
 * Purpose: Sprint 27's instructions (V5-PROGRAM-SPEC sections 4.2, 5.6 and 5.8), built by the Codama client with every
 *          program address derived here: a seeder's entry (`seeder_join_campaign`), a voucher loaded by the voucher
 *          authority or the admin (`voucher_load`), spent by its baker as an entry (`user_join_with_voucher`), and
 *          reclaimed for its loader once expired (`voucher_reclaim`), or for the fee vault once that loader no longer holds
 *          the role (spec 1.0.5, Sprint 26).
 * Version: 0.1.1 (Sprint 26: `voucher_reclaim` with the config and the fee vault)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26
 *
 * A builder checks nothing a program rule decides (A-10): the program refuses a seeder entry outside its range or
 * window, a voucher that is not the signer's or has expired, and a reclaim before expiry. Every voucher builder takes
 * only what the chain stores (the baker, the nonce, the loader), never an address the caller chooses for the money.
 */
import { type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getSeederJoinCampaignInstruction,
  getUserJoinWithVoucherInstruction,
  getVoucherLoadInstruction,
  getVoucherReclaimInstruction,
} from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT, Side } from "../../read/constants";
import {
  configAddress,
  entryAddress,
  feeVaultAddress,
  joinAddress,
  vaultAddress,
  voucherAddress,
} from "../../read/pdas";

/** The slots every join shares, derived for one baker's `joinIndex`-th join in `campaign`. */
async function joinSlots(baker: TransactionSigner, campaign: Address, metricAccount: Address, joinIndex: number) {
  return {
    config: await configAddress(),
    campaign,
    vault: await vaultAddress(campaign),
    entry: await entryAddress(campaign, baker.address),
    metricAccount,
    join: await joinAddress(campaign, baker.address, joinIndex),
    solUsdPrice: SOL_USD_ACCOUNT,
  };
}

/**
 * `seeder_join_campaign`: any wallet, US$`usd` within the config's seeder range, charged at the SOL/USD price at most
 * `maxLamports`, before the campaign's `seeder_until`; `expectedParamsVersion` binds the price rules (A-9 with
 * `expectedEntryTotal`). `joinIndex` is the seeder's `join_count` before this join.
 */
export async function buildSeederJoinCampaign(a: {
  seeder: TransactionSigner;
  campaign: Address;
  /** The campaign's stored `metric_account`. */
  metricAccount: Address;
  side: Side;
  usd: bigint;
  maxLamports: bigint;
  minReturnBps: number;
  expectedEntryTotal: bigint;
  expectedParamsVersion: number;
  joinIndex: number;
}): Promise<Instruction> {
  return getSeederJoinCampaignInstruction({
    seeder: a.seeder,
    ...(await joinSlots(a.seeder, a.campaign, a.metricAccount, a.joinIndex)),
    side: a.side,
    usd: a.usd,
    maxLamports: a.maxLamports,
    minReturnBps: a.minReturnBps,
    expectedEntryTotal: a.expectedEntryTotal,
    expectedParamsVersion: a.expectedParamsVersion,
  });
}

/**
 * `voucher_load`: the voucher authority or the admin (`loader`) funds `lamports` for `baker`'s voucher `nonce` and pays
 * its rent; both come back to it when the voucher is spent (the rent) or reclaimed (both). Never for the loader itself
 * (`VoucherForItsLoader`). A retried load finds the voucher created and fails while it lives (A-9); once it is spent or
 * reclaimed the same nonce loads a new one, so the nonce is drawn once and saved.
 */
export async function buildVoucherLoad(a: {
  loader: TransactionSigner;
  baker: Address;
  lamports: bigint;
  nonce: bigint;
}): Promise<Instruction> {
  return getVoucherLoadInstruction({
    loader: a.loader,
    config: await configAddress(),
    voucher: await voucherAddress(a.baker, a.nonce),
    baker: a.baker,
    lamports: a.lamports,
    nonce: a.nonce,
  });
}

/**
 * `user_join_with_voucher`: the voucher's baker spends voucher `nonce` as an entry; `loader` is the voucher's stored
 * `loaded_by`, which gets its rent back. `maxTurboLamports` bounds the Turbo, paid from the baker's own SOL (Sprint
 * 28; 0 or left out: no Turbo).
 */
export async function buildJoinWithVoucher(a: {
  baker: TransactionSigner;
  campaign: Address;
  metricAccount: Address;
  nonce: bigint;
  loader: Address;
  side: Side;
  minReturnBps: number;
  expectedEntryTotal: bigint;
  joinIndex: number;
  maxTurboLamports?: bigint;
}): Promise<Instruction> {
  return getUserJoinWithVoucherInstruction({
    baker: a.baker,
    ...(await joinSlots(a.baker, a.campaign, a.metricAccount, a.joinIndex)),
    voucher: await voucherAddress(a.baker.address, a.nonce),
    loader: a.loader,
    side: a.side,
    minReturnBps: a.minReturnBps,
    expectedEntryTotal: a.expectedEntryTotal,
    maxTurboLamports: a.maxTurboLamports ?? 0n,
  });
}

/**
 * `voucher_reclaim`: anyone, from the voucher's `expires_at` on, sends its every lamport to its stored loader while it
 * is still the voucher authority or the admin, and to the fee vault otherwise (spec 1.0.5 section 5.8). The shape the
 * keeper injects (`services/keeper/src/v5-builders.ts`, `VoucherReclaimStep`): the voucher and the loader it stores,
 * both read from the chain; the config and the fee vault are derived here.
 */
export async function buildVoucherReclaim(a: { voucher: Address; loader: Address }): Promise<Instruction> {
  return getVoucherReclaimInstruction({
    voucher: a.voucher,
    loader: a.loader,
    config: await configAddress(),
    feeVault: await feeVaultAddress(),
  });
}
