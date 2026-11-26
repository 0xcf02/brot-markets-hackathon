/**
 * Purpose: Sprint 50's pairs for ./builders.test.ts and ./pot-settle-builders.test.ts: each of the pot's eight tally,
 *          snapshot, settlement and close instructions (68 and 70 to 76) built by the SDK, beside the test kit's own
 *          encoding of it (tests/brot/stubs-v5.ts `SCAFFOLD`), on the question of ./pot-pairs.ts: one entry (answer 4),
 *          the tally's first join, a creator and a rent payer apart from the signer.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { stub, stubIx } from "../brot/stubs-v5";
import { KEY } from "./pot-pairs";

/** The eight pairs, one per instruction: its IDL name, the SDK's, then the kit's. */
export async function sdkPairs50(
  who: TransactionSigner,
  other: Address,
  answer = 4,
): Promise<[string, Instruction, Instruction][]> {
  const pot = await P.potPda(KEY);
  const at = {
    pot,
    potVault: await P.potVaultPda(pot),
    cake: await P.potCakePda(pot),
    question: await P.questionPda(KEY),
    potEntry: await P.potEntryPda(pot, who.address, answer),
    baker: who.address,
    creator: other,
    recipient: other,
    sponsor: other,
    rentPayer: other,
  };
  const kit = (name: string) => stubIx(stub(name), who, {}, at);
  // The tally's listed slots only: its join accounts follow them (./pot-settle-builders.test.ts reads those).
  const tally = await T.buildPotTally({ pot, baker: who.address, answer, from: 0, to: 1 });
  const listed = stub("PotTally").slots.length;
  return [
    ["PotTally", { ...tally, accounts: (tally.accounts ?? []).slice(0, listed) }, await kit("PotTally")],
    ["PotFinalize", await T.buildPotFinalize({ pot }), await kit("PotFinalize")],
    ["PotSettleEntry", await T.buildPotSettleEntry({ pot, baker: who.address, answer }), await kit("PotSettleEntry")],
    ["PotCollectFee", await T.buildPotCollectFee({ pot }), await kit("PotCollectFee")],
    [
      "PotSettleCreatorShare",
      await T.buildPotSettleCreatorShare({ pot, creator: other }),
      await kit("PotSettleCreatorShare"),
    ],
    ["PotSettlePrize", await T.buildPotSettlePrize({ pot, recipient: other }), await kit("PotSettlePrize")],
    [
      "PotSettleSponsorPrize",
      await T.buildPotSettleSponsorPrize({ pot, sponsor: other }),
      await kit("PotSettleSponsorPrize"),
    ],
    ["PotClose", await T.buildPotClose({ pot, rentPayer: other, question: at.question }), await kit("PotClose")],
  ];
}
