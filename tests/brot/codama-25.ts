/**
 * Purpose: Sprint 25's four instructions built by the Codama client (packages/sdk/src/idl/generated) and by the kit
 *          (./instructions-25.ts), in pairs, for the Codama spike: `credits_set`, `credits_close`,
 *          `user_open_with_credit` and `house_open_campaign`, each argument away from zero where it can be.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import { generateKeyPairSigner, type Instruction, type TransactionSigner } from "@solana/kit";

import * as C from "../../packages/sdk/src/idl/generated";
import * as I25 from "./instructions-25";
import * as P from "./program";
import { questionMarkerOf } from "./question";

/** The four pairs: Codama's instruction, then the kit's. */
export async function codamaPairs25(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const creator = (await generateKeyPairSigner()).address;
  const config = await P.configPda();
  const grant = { creator, loaf: 3, batch: 2, bakery: 1, level: 2, expiresAt: 1_805_155_200n, expectedRevision: 4 };
  const open = {
    id: 9n,
    feedId: P.BTC_USD_FEED_ID,
    target: -5n,
    deadlineAt: 1_800_000_000n,
    epoch: 3n,
    expectedParamsVersion: 2,
  };
  const campaign = await P.campaignPda(open.id);
  const metric = P.BTC_USD_ACCOUNT;
  const accounts = {
    config,
    campaign,
    vault: await P.vaultPda(campaign),
    question: await questionMarkerOf({ ...open, kind: 0, direction: P.Direction.Below, metric }),
    metricAccount: metric,
    solUsdPrice: P.SOL_USD_ACCOUNT,
  };
  const question = { ...open, kind: C.ReaderKind.PriceTouch, direction: C.Direction.Below };
  const kit = { ...open, direction: P.Direction.Below, maxLamports: 0n };
  return [
    [
      C.getCreditsSetInstruction({ authority: who, config, credits: await P.creditsPda(creator), ...grant }),
      await I25.creditsSetIx(who, grant),
    ],
    [
      C.getCreditsCloseInstruction({
        authority: who,
        config,
        credits: await P.creditsPda(creator),
        rentPayer: who.address,
      }),
      await I25.creditsCloseIx(who, creator, who.address),
    ],
    [
      C.getUserOpenWithCreditInstruction({
        creator: who,
        credits: await P.creditsPda(who.address),
        ...accounts,
        ...question,
        tier: C.Tier.Batch,
        coCreator: P.SYSTEM_PROGRAM_ID,
        coCreatorShareBps: 0,
        currency: C.Currency.Sol,
      }),
      await I25.openWithCreditIx(who, { ...kit, tier: P.Tier.Batch }),
    ],
    [
      C.getHouseOpenCampaignInstruction({ opener: who, ...accounts, ...question, currency: C.Currency.Sol }),
      await I25.houseOpenIx(who, kit),
    ],
  ];
}
