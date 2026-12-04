/**
 * Purpose: what a campaign run pays after the snapshot (Sprint 56, lane qp): what each wallet is owed is read from the SDK's
 *          math (../switches-check.ts), then the entries, the creator's share, the fee, the prize and the close are sent by the
 *          keeper's wallet and a kind 19 Cake is released, its rent back to the wallet that paid it; each wallet's change must
 *          equal what it was owed, and the lamports and units counted before equal those after (../switches-ledger.ts).
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Address } from "@solana/kit";

import { creatorShareStatus, decodeCake, decodeEntry, PROGRAM_ID, type Campaign } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { account, expectOk, send } from "../../validator/rpc";
import { expectedPayouts, expectPaidAsOwed } from "../switches-check";
import { money, programAccounts, tokenAccounts } from "../switches-ledger";
import { readCampaign, type Cx } from "./campaign-flow";
import { campaignExpect, type Expect } from "./expect";
import { allClosed, feeVaultHeld, ownersChecked } from "./closing";
import { ratesOf } from "./facts";
import { holdGolden } from "./golden";
import { check, say } from "./world";

/** The Cakes of the campaigns, by owner: their rent goes back to whoever paid it when `cake_release` closes them. */
async function cakeRents(cx: Cx) {
  const rents = new Map<Address, { payer: Address; owner: Address; lamports: bigint }>();
  for (const a of (await programAccounts(cx.w)).filter((a) => a.tag === "cake")) {
    const cake = decodeCake({ owner: PROGRAM_ID, data: a.data });
    rents.set(a.address, { payer: cake.payer, owner: cake.owner, lamports: a.lamports });
  }
  return rents;
}

/**
 * Everything after the finalization: the snapshot is recomputed from the run's own stakes and the config's rates (./expect.ts), the
 * rates, the mode and the void reason held to the scenario, each wallet's due read from the SDK's math over THAT snapshot, then
 * the entries, the share, the fee, the prize and the close are sent, a Cake released; each wallet's change must equal its due,
 * the fee vault's gain must equal what Brot keeps (a stated dust above it), the lamports and units counted before equal those
 * after, and nothing but the config and the fee vault is left.
 */
export async function payAll(cx: Cx, e: Expect) {
  const { w } = cx;
  const only = cx.made.campaigns[0]!;
  const stored = await readCampaign(cx, only.campaign);
  const rates = await ratesOf(cx);
  const open = cx.facts.opens.get(only.campaign)!;
  const joins = cx.facts.joins.filter((j) => j.owner === only.campaign);
  const mine = campaignExpect(cx, rates, open.quote, stored, joins, e);
  const { snap } = mine;
  const fields: Partial<Campaign> = {
    ...{ settleMode: snap.mode, winningTotal: snap.winningTotal, losingTotal: snap.losingTotal },
    ...{ feeTotal: snap.feeTotal, creatorShare: snap.creatorShare, distributable: snap.distributable },
    creatorShareFromFee: snap.creatorShareFromFee,
  };
  for (const a of (await programAccounts(w)).filter((a) => a.tag === "entry")) {
    const en = decodeEntry({ owner: PROGRAM_ID, data: a.data });
    const sent = joins.filter((j) => j.baker === en.baker);
    const [yes, no] = [0, 1].map((side) => sent.filter((j) => j.answer === side).reduce((s, j) => s + j.amount, 0n));
    const lateYes = sent
      .filter((j) => j.answer === 0 && e.lateAfter !== undefined && j.at > e.lateAfter)
      .reduce((s, j) => s + j.amount, 0n);
    check(en.lateYes === lateYes, `an entry's late YES is ${en.lateYes}, the scenario's ${lateYes}`);
    check(
      en.amountYes === yes && en.amountNo === no,
      `an entry holds ${en.amountYes}/${en.amountNo}, the baker sent ${yes}/${no}`,
    );
  }
  const owed = await expectedPayouts(w, cx.made, new Map([[only.campaign as string, fields]]));
  ownersChecked(w, cx.made, owed.owed);
  const cakes = await cakeRents(cx);
  for (const cake of cakes.values()) {
    const was = owed.owed.get(cake.payer) ?? { sol: 0n, usdc: 0n };
    owed.owed.set(cake.payer, { sol: was.sol + cake.lamports, usdc: was.usdc });
  }
  const tokens = await tokenAccounts(w, cx.made);
  const before = await money(w, cx.made, tokens);
  const usdc = cx.usdc ? { mint: w.mint } : undefined;
  const tx = async (label: string, ix: Awaited<ReturnType<typeof B.buildCollectFee>>) =>
    expectOk(await send(w.rpc, cx.keeper, [ix]), label);
  for (const c of cx.made.campaigns) {
    const k = await readCampaign(cx, c.campaign);
    for (const a of (await programAccounts(w)).filter((a) => a.tag === "entry")) {
      const en = decodeEntry({ owner: PROGRAM_ID, data: a.data });
      if (en.campaign === c.campaign)
        await tx("settle_entry", await B.buildSettleEntry({ campaign: c.campaign, baker: en.baker, usdc }));
    }
    const after = await readCampaign(cx, c.campaign);
    if (!after.creatorShareSettled && creatorShareStatus(after).status === "due")
      await tx(
        "settle_creator_share",
        await B.buildSettleCreatorShare({ campaign: c.campaign, creator: k.creator, usdc }),
      );
    if (!after.feeCollected) await tx("collect_fee", await B.buildCollectFee({ campaign: c.campaign, usdc }));
    if (!(await readCampaign(cx, c.campaign)).prizeSettled)
      await tx("settle_prize", await B.buildSettlePrize({ campaign: c.campaign, recipient: k.creator, usdc }));
    await tx(
      "close_campaign",
      await B.buildCloseCampaign({ campaign: c.campaign, rentPayer: k.rentPayer, question: k.question, usdc }),
    );
    for (const [cake, info] of cakes) {
      if (info.owner !== c.campaign) continue;
      await tx("cake_release", await B.buildCakeRelease({ owner: c.campaign, payer: info.payer }));
      check((await account(w.rpc, cake)) === null, "the Cake is closed by its release");
    }
  }
  const left = await allClosed(w);
  const after = await money(w, cx.made, tokens);
  check(
    after.lamports === before.lamports,
    `lamports counted before and after: ${before.lamports} = ${after.lamports}`,
  );
  check(after.usdc === before.usdc, `USDC units counted before and after: ${before.usdc} = ${after.usdc}`);
  holdGolden(cx, owed.owed);
  const parties = await expectPaidAsOwed(w, cx.made, owed);
  const gain = await feeVaultHeld(cx, mine.kept);
  say("fee vault", `gained ${gain.sol} lamports and ${gain.usdc} units; Brot keeps ${mine.kept.brot}`);
  return { parties, before, after, left, owed: owed.owed };
}
