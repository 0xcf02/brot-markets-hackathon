/**
 * Purpose: what the tests of Sprint 27 share (V5-PROGRAM-SPEC sections 5.6 and 5.8): a world with the voucher
 *          authority named beside Sprint 25's roles; a voucher loaded, read back through the kit's own layout, spent
 *          and reclaimed; a seeder's entry at the SOL/USD price; and a default campaign driven to each settle mode
 *          (a NO, a stale-feed void, a one-sided pot). Every transaction is built by the SDK's builders, so every test on
 *          these paths runs them against the program; a slot or a byte the SDK cannot write goes through the kit's raw
 *          builders (./instructions-27.ts).
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 */
import { type Address, type KeyPairSigner } from "@solana/kit";

import { decodeEntry, entryAddress, openingPaidLamports } from "@brot/sdk/read";
import {
  buildFinalizeCampaign,
  buildJoinWithVoucher,
  buildResolveCampaign,
  buildSeederJoinCampaign,
  buildSetSwitches,
  buildTallyLateJoins,
  buildVoucherLoad,
  buildVoucherReclaim,
} from "@brot/sdk/tx";

import { solUsdReading } from "./entry-price";
import { BTC_PRICE, DEFAULT_LIMITS, DEFAULT_SWITCHES, nextJoinIndex, readCampaign } from "./flows";
import { rolesWorld, setRoles, type RolesWorld } from "./free-openings";
import * as I from "./instructions";
import { decode } from "./layouts";
import { tryOpen } from "./opening";
import * as P from "./program";
import { accountData, expectOk, fundedWallet, send, setPriceAccount, setTime, type World } from "./setup";
import { VOUCHER } from "./structs-v5";

export type VoucherWorld = RolesWorld & { voucherAuthority: KeyPairSigner; baker: KeyPairSigner };

/** Sprint 25's roles world with the voucher authority named too, apart from every other key, and a baker. */
export async function voucherWorld(): Promise<VoucherWorld> {
  const w = await rolesWorld();
  const voucherAuthority = await fundedWallet(w, 100n);
  await setRoles(w, w.admin, {
    opener: w.opener.address,
    authority: w.authority.address,
    voucher: voucherAuthority.address,
  });
  return { ...w, voucherAuthority, baker: await fundedWallet(w) };
}

/** `admin_set_switches` with the default kinds and `features` (spec section 6.1). */
export const switchesIx = (admin: KeyPairSigner, features: number) =>
  buildSetSwitches({ admin, switches: { kindsEnabled: DEFAULT_SWITCHES.kinds_enabled, featuresEnabled: features } });

/** `admin_set_limits` with the defaults and a voucher validity of `secs` (at least a day, section 3.2). */
export const validityIx = (admin: KeyPairSigner, secs: number) =>
  I.setLimitsIx(admin, { ...DEFAULT_LIMITS, voucher_validity_secs: secs });

export const loadIx = (loader: KeyPairSigner, baker: Address, lamports: bigint, nonce = 0n) =>
  buildVoucherLoad({ loader, baker, lamports, nonce });
export const load = async (w: World, loader: KeyPairSigner, baker: Address, lamports: bigint, nonce = 0n) =>
  send(w, [await loadIx(loader, baker, lamports, nonce)]);

/** `baker`'s voucher `nonce` as the kit's layout reads it, or `null` when the address holds no data. */
export async function readVoucher(w: World, baker: Address, nonce = 0n): Promise<Record<string, any> | null> {
  const account = w.client.svm.getAccount(await P.voucherPda(baker, nonce));
  return account.exists && account.data.length > 0 ? decode(VOUCHER, account.data) : null;
}

export type Spend = { nonce?: bigint; side?: number; minReturnBps?: number; maxTurboLamports?: bigint };

/** `user_join_with_voucher` of `baker`'s voucher `nonce` in `campaign`, its stored loader read from the voucher. */
export async function spendIx(w: World, baker: KeyPairSigner, campaign: Address, s: Spend = {}) {
  const nonce = s.nonce ?? 0n;
  const held = await readVoucher(w, baker.address, nonce);
  const entry = w.client.svm.getAccount(await P.entryPda(campaign, baker.address));
  const total = entry.exists && entry.data.length > 0 ? entryTotalOf(entry.data) : 0n;
  return buildJoinWithVoucher({
    baker,
    campaign,
    metricAccount: readCampaign(w, campaign).metric_account as Address,
    nonce,
    loader: (held?.loaded_by as Address) ?? baker.address,
    side: s.side ?? P.Side.Yes,
    minReturnBps: s.minReturnBps ?? 0,
    expectedEntryTotal: total,
    joinIndex: await nextJoinIndex(w, campaign, baker.address),
    maxTurboLamports: s.maxTurboLamports,
  });
}
export const spend = async (w: World, baker: KeyPairSigner, campaign: Address, s: Spend = {}) =>
  send(w, [await spendIx(w, baker, campaign, s)]);

const entryTotalOf = (data: Uint8Array) => {
  const e = decodeEntry({ owner: P.PROGRAM_ID, data });
  return e.amountYes + e.amountNo;
};

export const reclaimIx = async (baker: Address, loader: Address, nonce = 0n) =>
  buildVoucherReclaim({ voucher: await P.voucherPda(baker, nonce), loader });

/** What a seeder entry of US$`usd` costs at the world's SOL/USD price, charged at `price − conf`. */
export function seederCost(w: World, usd: bigint): bigint {
  const r = solUsdReading(w);
  return openingPaidLamports(usd, r.price - r.conf, r.exponent);
}

export type Seed = { side?: number; maxLamports?: bigint; expectedParamsVersion?: number; minReturnBps?: number };

/** `seeder_join_campaign` of US$`usd` by `seeder`, bounded at its exact cost unless `maxLamports` says otherwise. */
export async function seederIx(w: World, seeder: KeyPairSigner, campaign: Address, usd: bigint, s: Seed = {}) {
  const entry = w.client.svm.getAccount(await P.entryPda(campaign, seeder.address));
  return buildSeederJoinCampaign({
    seeder,
    campaign,
    metricAccount: readCampaign(w, campaign).metric_account as Address,
    side: s.side ?? P.Side.Yes,
    usd,
    maxLamports: s.maxLamports ?? seederCost(w, usd),
    minReturnBps: s.minReturnBps ?? 0,
    expectedEntryTotal: entry.exists && entry.data.length > 0 ? entryTotalOf(entry.data) : 0n,
    expectedParamsVersion: s.expectedParamsVersion ?? 0,
    joinIndex: await nextJoinIndex(w, campaign, seeder.address),
  });
}
export const seed = async (w: World, seeder: KeyPairSigner, campaign: Address, usd: bigint, s: Seed = {}) =>
  send(w, [await seederIx(w, seeder, campaign, usd, s)]);

/** A paid default campaign (BTC/USD above 110% in seven days) by the world's creator. */
export async function opened(w: RolesWorld) {
  const o = await tryOpen(w, w.creator);
  expectOk(o.sent);
  return o;
}

/** Every baker's joins tallied, then the review window ended and the snapshot taken. */
export async function tallyAndFinalize(w: World, campaign: Address, bakers: readonly Address[]) {
  for (const baker of bakers) {
    const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, await entryAddress(campaign, baker)) });
    if (entry.joinsTallied === entry.joinCount) continue;
    const ix = await buildTallyLateJoins({ campaign, baker, from: entry.joinsTallied, to: entry.joinCount });
    expectOk(await send(w, [ix]));
  }
  setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
  expectOk(await send(w, [await buildFinalizeCampaign({ campaign })]));
}

/** A stale-feed void (an automatic void): BTC/USD last written 700 s before the deadline, read after it; in review. */
export async function resolveVoid(w: World, campaign: Address) {
  const deadline = readCampaign(w, campaign).deadline_at as bigint;
  setTime(w.client, deadline + 120n);
  const posted = { price: BTC_PRICE, conf: 0n, publishTime: deadline - 700n, postedSlot: 0n };
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", posted);
  expectOk(await send(w, [buildResolveCampaign({ campaign, metricAccount: P.BTC_USD_ACCOUNT })]));
}
