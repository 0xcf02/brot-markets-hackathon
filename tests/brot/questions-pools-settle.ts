/**
 * Purpose: the settlement of a HOUSE campaign for the LiteSVM tests of kinds 11 to 15, 17 and 18 (Sprints 53 and 54): every baker tallied, the
 *          snapshot after the review, each entry settled, the fee collected (a house campaign's creator share is Brot's,
 *          `collect_fee` takes it: `settle_creator_share` is refused, `CreatorShareNotDue`), the close. What each baker received.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildCloseCampaign, buildCollectFee, buildSettleEntry, buildSettlePrize } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import type { PoolsWorld } from "./questions-pools-kit";
import { balance, expectOk, send } from "./setup";
import { ataOf, tokenBalance } from "./usdc-kit";
import { tallyAndFinalize } from "./vouchers";

/** What `who` holds: lamports for a SOL campaign, units in its ATA for a USDC one. */
const holding = async (w: PoolsWorld, who: Address, usdc: boolean) =>
  usdc ? tokenBalance(w, await ataOf(who, w.mint)) : balance(w, who);

/** From a resolved house campaign to its close: what each baker received, and whether the campaign account is gone. */
export async function settleHouse(w: PoolsWorld, campaign: Address, bakers: KeyPairSigner[]) {
  const k0 = readCampaign(w, campaign);
  const usdc = k0.currency === Currency.Usdc;
  const token = usdc ? w.usdc : undefined;
  await tallyAndFinalize(
    w,
    campaign,
    bakers.map((b) => b.address),
  );
  const k = readCampaign(w, campaign);
  const paid: bigint[] = [];
  for (const baker of bakers) {
    const before = await holding(w, baker.address, usdc);
    expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address, usdc: token })]));
    paid.push((await holding(w, baker.address, usdc)) - before);
  }
  if (!k.prize_settled)
    expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: k.creator as Address, usdc: token })]));
  if (!k.fee_collected) expectOk(await send(w, [await buildCollectFee({ campaign, usdc: token })]));
  const close = { campaign, rentPayer: k.rent_payer as Address, question: k.question as Address, usdc: token };
  expectOk(await send(w, [await buildCloseCampaign(close)]));
  return { paid, gone: !w.client.svm.getAccount(campaign).exists, k };
}
