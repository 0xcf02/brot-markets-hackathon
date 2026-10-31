/**
 * Purpose: a settlement step of a USDC campaign or voucher, built with its token tail (V5-PROGRAM-SPEC 1.0.10 §5.13;
 *          Sprint 29's open item 1, Sprint 37 lane s37a): the SDK's own builders with the mint the campaign or voucher
 *          holds, and the escrow slots for each recipient whose ATA is frozen or given away (Sprint 29b), never an
 *          account the keeper chooses: every wallet is the step's stored one. `payoutsOf` names who a step pays, and
 *          from which source (the campaign, or the voucher), so the caller reads their ATAs first.
 *          `payoutsDue` says who a step pays now, by the campaign's flags (the co-creator's part its own).
 * Version: 0.2.0 (Sprint 37's fix round: `payoutsDue`)
 * Sprint:  37 (lane s37a)
 */
import type { Address } from "@solana/kit";
import { splitShare, type Campaign } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildFinalizeCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
  buildSettleSealedFee,
  buildSettleSponsorPrize,
  buildSweepFees,
  buildTallyLateJoins,
  buildVoucherReclaim,
} from "@brot/sdk/tx";

import type { Item } from "./landing";
import { stepKey, type Step } from "./settle-plan";

/** A wallet a step pays and the source its escrow would be of. */
export type Payout = { wallet: Address; source: Address };

/** Who `step` pays in tokens: the stored wallets, in the order the program pays them. */
export function payoutsOf(step: Step): Payout[] {
  switch (step.kind) {
    case "settleEntry":
      return [{ wallet: step.baker, source: step.campaign }];
    case "creatorShare":
      return [step.creator, ...(step.coCreator ? [step.coCreator] : [])].map((wallet) => ({
        wallet,
        source: step.campaign,
      }));
    case "settlePrize":
      return [{ wallet: step.recipient, source: step.campaign }];
    case "sealedFee":
    case "sponsorPrize":
      return [{ wallet: step.sponsor, source: step.campaign }];
    case "voucherReclaim":
      return [{ wallet: step.loader, source: step.voucher }];
    default:
      return [];
  }
}

/**
 * Who `step` pays now, by the campaign's stored flags (Sprint 37's fix round, the diff-audit's S37A-03): a creator
 * share pays only a part above zero not settled yet (`splitShare` of the stored share and split), so an escrow slot or
 * a hold is never asked for a part the program will not route; every other step pays its stored wallets.
 */
export function payoutsDue(step: Step, c: Campaign): Payout[] {
  if (step.kind !== "creatorShare") return payoutsOf(step);
  const parts = splitShare(c.creatorShare, c.coCreatorShareBps);
  const mine = !c.creatorShareSettled && parts.creator > 0n ? [step.creator] : [];
  const theirs = step.coCreator && !c.coCreatorShareSettled && parts.coCreator > 0n ? [step.coCreator] : [];
  return [...mine, ...theirs].map((wallet) => ({ wallet, source: step.campaign }));
}

/**
 * `step` in USDC of `mint`; `escrow` holds the wallets whose payout moves into their escrow. A voucher's reclaim goes to
 * the fee vault's token account when its loader no longer holds the role (`toFeeVault`, as the program decides).
 */
export async function buildUsdcStep(
  step: Step,
  mint: Address,
  escrow: ReadonlySet<string>,
  toFeeVault = false,
): Promise<Item> {
  const usdc = { mint };
  const key = stepKey(step);
  const held = (wallet: Address) => escrow.has(wallet);
  switch (step.kind) {
    case "tally":
      return { key, kind: step.kind, ix: await buildTallyLateJoins(step) };
    case "finalize":
      return { key, kind: step.kind, ix: await buildFinalizeCampaign(step) };
    case "settleEntry":
      return { key, kind: step.kind, ix: await buildSettleEntry({ ...step, usdc, escrow: held(step.baker) }) };
    case "creatorShare": {
      const parts = { creator: held(step.creator), coCreator: step.coCreator ? held(step.coCreator) : false };
      return { key, kind: step.kind, ix: await buildSettleCreatorShare({ ...step, usdc, escrow: parts }) };
    }
    case "collectFee":
      return { key, kind: step.kind, ix: await buildCollectFee({ ...step, usdc }) };
    case "settlePrize":
      return { key, kind: step.kind, ix: await buildSettlePrize({ ...step, usdc, escrow: held(step.recipient) }) };
    case "sealedFee":
      return { key, kind: step.kind, ix: await buildSettleSealedFee({ ...step, usdc, escrow: held(step.sponsor) }) };
    case "sponsorPrize":
      return { key, kind: step.kind, ix: await buildSettleSponsorPrize({ ...step, usdc, escrow: held(step.sponsor) }) };
    case "close":
      return { key, kind: step.kind, ix: await buildCloseCampaign({ ...step, usdc }) };
    case "voucherReclaim": {
      const tail = { mint, toFeeVault, escrow: held(step.loader) };
      return { key, kind: step.kind, ix: await buildVoucherReclaim({ ...step, usdc: tail }) };
    }
    case "sweep":
      return { key, kind: step.kind, ix: await buildSweepFees({ ...step, usdc }) };
  }
}
