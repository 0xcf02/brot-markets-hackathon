/**
 * Purpose: Sprint 26's two instructions built by the Codama client (packages/sdk/src/idl/generated) and by the kit
 *          (./instructions-26.ts), in pairs, for the Codama spike: `sponsor_add_prize` and `settle_sponsor_prize`, each
 *          argument away from zero.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import { generateKeyPairSigner, type Instruction, type TransactionSigner } from "@solana/kit";

import * as C from "../../packages/sdk/src/idl/generated";
import * as I26 from "./instructions-26";
import * as P from "./program";

/** The two pairs: Codama's instruction, then the kit's. */
export async function codamaPairs26(who: TransactionSigner): Promise<[Instruction, Instruction][]> {
  const sponsor = (await generateKeyPairSigner()).address;
  const campaign = await P.campaignPda(9n);
  const vault = await P.vaultPda(campaign);
  const terms = { usd: 750n, maxLamports: 9n, expectedParamsVersion: 4 };
  return [
    [
      C.getSponsorAddPrizeInstruction({
        sponsor: who,
        config: await P.configPda(),
        campaign,
        vault,
        prizeSponsor: await P.prizeSponsorPda(campaign, who.address),
        solUsdPrice: P.SOL_USD_ACCOUNT,
        ...terms,
      }),
      await I26.sponsorAddPrizeIx(who, campaign, terms),
    ],
    [
      C.getSettleSponsorPrizeInstruction({
        prizeSponsor: await P.prizeSponsorPda(campaign, sponsor),
        campaign,
        vault,
        sponsor,
      }),
      await I26.settleSponsorPrizeIx(campaign, sponsor),
    ],
  ];
}
