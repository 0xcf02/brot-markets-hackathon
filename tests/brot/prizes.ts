/**
 * Purpose: what the tests of Sprint 26 share (V5-PROGRAM-SPEC 1.0.5 section 5.5): a world with two third-party
 *          sponsors beside Sprint 27's roles and voucher authority; what a prize costs at the world's SOL/USD price and
 *          its two parts at a campaign's copied rate; an add and a settlement built by the SDK's builders; the
 *          `PrizeSponsor` read back through the kit's own layout; and a campaign's books as the program keeps them, to
 *          hold the vault to them before the fee and the prize leave (I1′). A slot or a byte the SDK cannot write goes
 *          through the kit's raw builders (./instructions-26.ts).
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { openingPaidLamports, splitPrize, type PrizeParts } from "@brot/sdk/read";
import { buildSettleSponsorPrize, buildSponsorAddPrize } from "@brot/sdk/tx";

import { solUsdReading } from "./entry-price";
import { readCampaign } from "./flows";
import { decode } from "./layouts";
import * as P from "./program";
import { balance, fundedWallet, rentFor, send, type World } from "./setup";
import { PRIZE_SPONSOR } from "./structs-v5";
import { voucherWorld, type VoucherWorld } from "./vouchers";

export type PrizeWorld = VoucherWorld & { sponsor: KeyPairSigner; second: KeyPairSigner };

/** Sprint 27's world (the roles, the voucher authority, a baker) with two third-party sponsors holding 1,000 SOL each. */
export async function prizeWorld(): Promise<PrizeWorld> {
  const w = await voucherWorld();
  return { ...w, sponsor: await fundedWallet(w, 1_000n), second: await fundedWallet(w, 1_000n) };
}

/** What a prize of US$`usd` costs at the world's SOL/USD price, charged at `price − conf`. */
export function prizeCost(w: World, usd: bigint): bigint {
  const r = solUsdReading(w);
  return openingPaidLamports(usd, r.price - r.conf, r.exponent);
}

/** The pot part and Brot's part of a prize of US$`usd` on `campaign`, at its copied `sponsor_prize_bps`. */
export const prizeParts = (w: World, campaign: Address, usd: bigint): PrizeParts =>
  splitPrize(prizeCost(w, usd), readCampaign(w, campaign).sponsor_prize_bps as number);

export type AddTerms = { maxLamports?: bigint; expectedParamsVersion?: number };

/** `sponsor_add_prize` of US$`usd` by `sponsor` on `campaign`, bounded at its exact cost unless `maxLamports` says. */
export const addPrizeIx = (w: World, sponsor: KeyPairSigner, campaign: Address, usd: bigint, t: AddTerms = {}) =>
  buildSponsorAddPrize({
    sponsor,
    campaign,
    usd,
    maxLamports: t.maxLamports ?? prizeCost(w, usd),
    expectedParamsVersion: t.expectedParamsVersion ?? 0,
  });
export const addPrize = async (w: World, sponsor: KeyPairSigner, campaign: Address, usd: bigint, t: AddTerms = {}) =>
  send(w, [await addPrizeIx(w, sponsor, campaign, usd, t)]);

export const settlePrizeIx = (campaign: Address, sponsor: Address) => buildSettleSponsorPrize({ campaign, sponsor });
export const settlePrize = async (w: World, campaign: Address, sponsor: Address) =>
  send(w, [await settlePrizeIx(campaign, sponsor)]);

/** `sponsor`'s prize on `campaign` as the kit's layout reads it, or `null` when the address holds no data. */
export async function readPrize(w: World, campaign: Address, sponsor: Address): Promise<Record<string, any> | null> {
  const account = w.client.svm.getAccount(await P.prizeSponsorPda(campaign, sponsor));
  return account.exists && account.data.length > 0 ? decode(PRIZE_SPONSOR, account.data) : null;
}

/** The rent of a `PrizeSponsor` (128 bytes) in this world. */
export const prizeRent = (w: World) => rentFor(w, 128);

/**
 * What the books still hold in `campaign`'s vault (`books_held`, spec 1.0.5 section 8), from its fields alone, before
 * the fee and the prize leave: what went in, less the payouts, the voucher principal sent on and the sponsors'
 * returns. Settlement tests compare the vault against it, above its rent (I1′).
 */
export function heldBeforeFees(w: World, campaign: Address): bigint {
  const c = readCampaign(w, campaign);
  const into = [
    c.pool_yes,
    c.pool_no,
    c.prize_lamports,
    c.opening_fee_lamports,
    c.sponsor_prize_lamports,
    c.sponsor_brot_lamports,
  ].reduce((sum: bigint, part) => sum + (part as bigint), 0n);
  const out = [c.paid_out_total, c.voucher_to_fee, c.sponsor_prize_returned, c.sponsor_brot_returned].reduce(
    (sum: bigint, part) => sum + (part as bigint),
    0n,
  );
  return into - out;
}

/** The vault's lamports above its rent-exempt minimum (a data-less account). */
export const vaultAboveRent = async (w: World, campaign: Address) =>
  balance(w, await P.vaultPda(campaign)) - rentFor(w, 0);
