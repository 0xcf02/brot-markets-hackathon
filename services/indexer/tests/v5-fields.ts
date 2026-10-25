/**
 * Purpose: the indexer tests' fake events with the scaffold's v5 fields (V5-PROGRAM-SPEC section 6): every changed
 *          event's new fields at zero, as the program writes them until their sprints, and a fake `CampaignOpened`'s
 *          v1 `creatorIsTeam` given as the `origin` that replaced it (a team key's free opening is House).
 * Version: 0.0.2 (the scaffold's review: the final `CampaignOpened`, the co-creator's part, the USDC fields)
 * Sprint:  23 (the scaffold after gate G0)
 */
import { Origin } from "@brot/sdk/read";

const ZERO_ADDRESS = "11111111111111111111111111111111";

const ZEROS: Record<string, Record<string, unknown>> = {
  CampaignOpened: {
    ...{ origin: Origin.Paid, tier: 0, currency: 0, reviewWindowSecs: 0, question: ZERO_ADDRESS },
    ...{ questionKey: new Uint8Array(32), contestStage1Secs: 0, contestStage2Secs: 0 },
    ...{ turboSurchargeBps: 0, turboFeeBps: 0, sponsorPrizeBps: 0, seederUntil: 0n, creditUsed: false },
    ...{ coCreator: ZERO_ADDRESS, coCreatorShareBps: 0, coCreatorShareReserved: 0n },
  },
  CreatorShareSettled: { coCreator: ZERO_ADDRESS, coCreatorAmount: 0n },
  ConfigChanged: { usdcMint: ZERO_ADDRESS, feeVaultTokenBump: 0 },
  EntryAdded: { flags: 0, turboAmount: 0n, usdMicros: 0n, pricePublishTime: 0n },
  CampaignFinalized: { turboWinning: 0n, turboLosing: 0n, turboFee: 0n, turboDistributable: 0n, sponsorPrizeLamports: 0n },
  EntrySettled: { turboAmount: 0n, voucherToFee: 0n },
  FeeCollected: { houseShare: 0n, turboFee: 0n },
};

/** `data` of event `name` with the v5 fields it lacks at zero; a `creatorIsTeam` becomes the origin. */
export function withV5(name: string, data: Record<string, unknown>): Record<string, unknown> {
  const { creatorIsTeam, ...rest } = data;
  const origin = creatorIsTeam === undefined ? {} : { origin: creatorIsTeam ? Origin.House : Origin.Paid };
  return { ...ZEROS[name], ...origin, ...rest };
}
