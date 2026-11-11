/**
 * Purpose: Sprint 27's four instructions built by the Codama client (packages/sdk/src/idl/generated) and by the kit
 *          (./instructions-27.ts), in pairs, for the Codama spike: `seeder_join_campaign`, `voucher_load`,
 *          `user_join_with_voucher` and `voucher_reclaim`, each argument away from zero where it can be.
 * Version: 0.1.1 (Sprint 26: `voucher_reclaim` with the config and the fee vault)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26
 */
import { generateKeyPairSigner, type Instruction, type TransactionSigner } from "@solana/kit";

import * as C from "../../packages/sdk/src/idl/generated";
import * as I27 from "./instructions-27";
import * as P from "./program";

/** The four pairs: Codama's instruction, then the kit's. */
export async function codamaPairs27(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const [baker, loader] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
  const campaign = await P.campaignPda(9n);
  const metric = P.BTC_USD_ACCOUNT;
  const config = await P.configPda();
  const slots = {
    config,
    campaign,
    vault: await P.vaultPda(campaign),
    entry: await P.entryPda(campaign, who.address),
    metricAccount: metric,
    join: await P.joinPda(campaign, who.address, 2),
    solUsdPrice: P.SOL_USD_ACCOUNT,
  };
  const seeder = { minReturnBps: 11, expectedEntryTotal: 3n, expectedParamsVersion: 4, usd: 750n, maxLamports: 9n };
  const spend = { minReturnBps: 12, expectedEntryTotal: 4n, maxTurboLamports: 6n };
  const voucher = await P.voucherPda(who.address, 7n);
  return [
    [
      C.getSeederJoinCampaignInstruction({ seeder: who, ...slots, side: C.Side.No, ...seeder }),
      await I27.seederJoinIx(who, campaign, metric, { side: P.Side.No, ...seeder, joinIndex: 2 }),
    ],
    [
      C.getVoucherLoadInstruction({
        loader: who,
        config,
        voucher: await P.voucherPda(baker, 7n),
        baker,
        lamports: 5n,
        nonce: 7n,
        currency: C.Currency.Sol,
      }),
      await I27.voucherLoadIx(who, baker, 5n, 7n),
    ],
    [
      C.getUserJoinWithVoucherInstruction({ baker: who, ...slots, voucher, loader, side: C.Side.Yes, ...spend }),
      await I27.joinWithVoucherIx(who, campaign, metric, {
        side: P.Side.Yes,
        ...spend,
        nonce: 7n,
        loader,
        joinIndex: 2,
      }),
    ],
    [
      C.getVoucherReclaimInstruction({ voucher, loader, config, feeVault: await P.feeVaultPda() }),
      await I27.voucherReclaimIx(voucher, loader),
    ],
  ];
}
