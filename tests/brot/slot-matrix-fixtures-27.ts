/**
 * Purpose: the slot matrix's baselines for Sprint 27's four instructions, spread into slot-matrix-fixtures.ts's table
 *          through slot-matrix-fixtures-v5.ts: a seeder's entry of US$500 in a paid campaign; the voucher authority's
 *          load of a voucher; the baker's spend of its voucher in a paid campaign; and the reclaim of an expired
 *          voucher by any wallet. Each in a world of its own (./vouchers.ts), each accepted by the program before its
 *          cases run.
 * Version: 0.1.1 (Sprint 26: the reclaim's builder awaits its config and fee vault)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26
 */
import type { Address, Instruction } from "@solana/kit";

import * as I27 from "./instructions-27";
import * as P from "./program";
import { expectOk, now, send, setTime, type World } from "./setup";
import { load, opened, seederCost, validityIx, voucherWorld } from "./vouchers";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_27: Record<string, () => Promise<Baseline>> = {
  SeederJoinCampaign: async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const terms = { side: P.Side.Yes, usd: 500n, maxLamports: seederCost(w, 500n) };
    return { w, ix: await I27.seederJoinIx(w.baker, campaign, P.BTC_USD_ACCOUNT, terms) };
  },
  VoucherLoad: async () => {
    const w = await voucherWorld();
    return { w, ix: await I27.voucherLoadIx(w.voucherAuthority, w.baker.address, P.SOL, 0n) };
  },
  UserJoinWithVoucher: async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL));
    const terms = { side: P.Side.No, nonce: 0n, loader: w.voucherAuthority.address as Address };
    return { w, ix: await I27.joinWithVoucherIx(w.baker, campaign, P.BTC_USD_ACCOUNT, terms) };
  },
  VoucherReclaim: async () => {
    const w = await voucherWorld();
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL));
    setTime(w.client, now(w.client) + 86_400n);
    const voucher = await P.voucherPda(w.baker.address, 0n);
    return { w, ix: await I27.voucherReclaimIx(voucher, w.voucherAuthority.address) };
  },
};
