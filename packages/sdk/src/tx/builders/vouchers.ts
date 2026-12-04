/**
 * Purpose: Sprint 27's instructions (V5-PROGRAM-SPEC sections 4.2, 5.6 and 5.8), built by the Codama client with every
 *          program address derived here: a seeder's entry (`seeder_join_campaign`), a voucher loaded by the voucher
 *          authority or the admin (`voucher_load`), spent by its baker as an entry (`user_join_with_voucher`), and
 *          reclaimed for its loader once expired (`voucher_reclaim`), or for the fee vault once that loader no longer holds
 *          the role (spec 1.0.5, Sprint 26).
 * Version: 0.2.1 (Sprint 29b: the reclaim's escrow slots, the fee vault's token account of the voucher's mint; 0.2.0,
 *          Sprint 29: USDC: the seeder's and the voucher's token tails, `voucher_load`'s currency; 0.1.1,
 *          Sprint 26: `voucher_reclaim` with the config and the fee vault)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26; 29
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
import { Currency, SOL_USD_ACCOUNT, Side } from "../../read/constants";
import {
  configAddress,
  entryAddress,
  feeVaultAddress,
  joinAddress,
  vaultAddress,
  voucherAddress,
} from "../../read/pdas";
import { withLedgerJoin } from "./ledger";
import {
  ataAddress,
  campaignTail,
  escrowSlots,
  feeVaultToken,
  heldToken,
  plainTail,
  withAccounts,
  type Usdc,
} from "./token-tail";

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
  /** Sprint 29: a USDC campaign's mint; `usd × 10^6` units from the seeder's ATA. */
  usdc?: Usdc;
  /** Sprint 55's fix round: an R3 campaign: `LedgerRules` leads the tail, before a USDC tail (`withLedgerJoin`). */
  r3?: boolean;
}): Promise<Instruction> {
  const ix = await withLedgerJoin(
    getSeederJoinCampaignInstruction({
      seeder: a.seeder,
      ...(await joinSlots(a.seeder, a.campaign, a.metricAccount, a.joinIndex)),
      side: a.side,
      usd: a.usd,
      maxLamports: a.maxLamports,
      minReturnBps: a.minReturnBps,
      expectedEntryTotal: a.expectedEntryTotal,
      expectedParamsVersion: a.expectedParamsVersion,
    }),
    a.r3,
  );
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [await ataAddress(a.seeder.address, a.usdc.mint)]));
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
  /** Sprint 29: a USDC voucher, `lamports` then in units from the loader's ATA into the voucher's token account. */
  usdc?: Usdc;
}): Promise<Instruction> {
  const voucher = await voucherAddress(a.baker, a.nonce);
  const ix = getVoucherLoadInstruction({
    loader: a.loader,
    config: await configAddress(),
    voucher,
    baker: a.baker,
    lamports: a.lamports,
    nonce: a.nonce,
    currency: a.usdc ? Currency.Usdc : Currency.Sol,
  });
  if (!a.usdc) return ix;
  const own = [await heldToken(voucher), await ataAddress(a.loader.address, a.usdc.mint)];
  return withAccounts(ix, plainTail(a.usdc, own));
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
  /** Sprint 29: a USDC campaign's mint: the voucher's token account in, the Turbo from the baker's ATA. */
  usdc?: Usdc;
  /** Sprint 55's fix round: an R3 campaign: `LedgerRules` leads the tail, before a USDC tail (`withLedgerJoin`). */
  r3?: boolean;
}): Promise<Instruction> {
  const voucher = await voucherAddress(a.baker.address, a.nonce);
  const ix = await withLedgerJoin(
    getUserJoinWithVoucherInstruction({
      baker: a.baker,
      ...(await joinSlots(a.baker, a.campaign, a.metricAccount, a.joinIndex)),
      voucher,
      loader: a.loader,
      side: a.side,
      minReturnBps: a.minReturnBps,
      expectedEntryTotal: a.expectedEntryTotal,
      maxTurboLamports: a.maxTurboLamports ?? 0n,
    }),
    a.r3,
  );
  if (!a.usdc) return ix;
  const own = [await ataAddress(a.baker.address, a.usdc.mint), await heldToken(voucher)];
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, own));
}

/**
 * `voucher_reclaim`: anyone, from the voucher's `expires_at` on, sends its every lamport to its stored loader while it
 * is still the voucher authority or the admin, and to the fee vault otherwise (spec 1.0.5 section 5.8). The shape the
 * keeper injects (`services/keeper/src/v5-builders.ts`, `VoucherReclaimStep`): the voucher and the loader it stores,
 * both read from the chain; the config and the fee vault are derived here.
 */
export async function buildVoucherReclaim(a: {
  voucher: Address;
  loader: Address;
  /**
   * Sprint 29: a USDC voucher's mint (its token account's), and where its units go: the loader's ATA while it still
   * holds the role, the fee vault's token account otherwise (`toFeeVault`), as the program decides from the config.
   * Sprint 29b: `escrow`, the loader's ATA frozen or given away, so the units move into its escrow of the voucher.
   */
  usdc?: Usdc & { toFeeVault: boolean; escrow?: boolean };
}): Promise<Instruction> {
  const ix = getVoucherReclaimInstruction({
    voucher: a.voucher,
    loader: a.loader,
    config: await configAddress(),
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  const to = a.usdc.toFeeVault ? await feeVaultToken(a.usdc.mint) : await ataAddress(a.loader, a.usdc.mint);
  const slots = await escrowSlots(a.voucher, a.usdc.mint, a.usdc.escrow && !a.usdc.toFeeVault ? [a.loader] : []);
  return withAccounts(ix, [...plainTail(a.usdc, [await heldToken(a.voucher), to]), ...slots]);
}
