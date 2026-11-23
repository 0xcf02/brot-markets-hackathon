/**
 * Purpose: the bakers and the settlement of the LiteSVM tests of kinds 9 and 10 (questions 50, 51 and 52): two bakers on
 *          both sides with what each paid in, and every settlement step from a resolved campaign to its close, with
 *          what each baker and the opener received.
 * Version: 0.1.0
 * Sprint:  46 (moved out of ./questions-clock-kit.ts in the fix round, which kept that file under 200 lines)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import type { QuestionsWorld } from "./questions-clock-kit";
import { balance, expectOk, fundedWallet, send } from "./setup";
import { ataOf, tokenBalance } from "./usdc-kit";
import { joinUsdc, USD, usdcBaker } from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

/**
 * Two bakers, YES then NO, `stake` each in the campaign's currency; `spent` is what each paid in (a SOL join also pays
 * its Entry's and its Join's rent, which settlement returns).
 */
export async function bake(w: QuestionsWorld, campaign: Address, usdc: boolean) {
  const stake = usdc ? 10n * USD : P.SOL;
  const bakers: KeyPairSigner[] = [];
  const spent: bigint[] = [];
  for (const side of [P.Side.Yes, P.Side.No]) {
    const baker = usdc ? await usdcBaker(w) : await fundedWallet(w);
    const before = balance(w, baker.address);
    const joined = usdc
      ? await joinUsdc(w, baker, campaign, side, stake)
      : await join(w, baker, campaign, { side, amount: stake });
    expectOk(joined);
    spent.push(usdc ? stake : before - balance(w, baker.address));
    bakers.push(baker);
  }
  return { bakers, stake, spent };
}

/** What `who` holds: lamports for a SOL campaign, units in its ATA for a USDC one. */
async function holding(w: QuestionsWorld, who: Address, usdc: boolean) {
  return usdc ? tokenBalance(w, await ataOf(who, w.mint)) : balance(w, who);
}

/**
 * From a resolved campaign to its close: every baker tallied and the snapshot after the review, each entry settled,
 * the creator share, the fee, the prize, the close. Returns what each baker and the opener received, and the fee.
 */
export async function settleAll(w: QuestionsWorld, campaign: Address, bakers: KeyPairSigner[]) {
  const k0 = readCampaign(w, campaign);
  const isUsdc = k0.currency === Currency.Usdc;
  const usdc = isUsdc ? w.usdc : undefined;
  await tallyAndFinalize(
    w,
    campaign,
    bakers.map((b) => b.address),
  );
  const k = readCampaign(w, campaign);
  const creator = k.creator as Address;
  const paid: bigint[] = [];
  for (const baker of bakers) {
    const before = await holding(w, baker.address, isUsdc);
    expectOk(await send(w, [await buildSettleEntry({ campaign, baker: baker.address, usdc })]));
    paid.push((await holding(w, baker.address, isUsdc)) - before);
  }
  if (!k.creator_share_settled) expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator, usdc })]));
  if (!k.fee_collected) expectOk(await send(w, [await buildCollectFee({ campaign, usdc })]));
  const before = await holding(w, creator, isUsdc);
  if (!k.prize_settled) expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: creator, usdc })]));
  const toOpener = (await holding(w, creator, isUsdc)) - before;
  const close = { campaign, rentPayer: k.rent_payer as Address, question: k.question as Address, usdc };
  expectOk(await send(w, [await buildCloseCampaign(close)]));
  const gone = !w.client.svm.getAccount(campaign).exists;
  return { mode: k.settle_mode as number, paid, toOpener, gone, fee: k.fee_total as bigint, k };
}
