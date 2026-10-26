/**
 * Purpose: P-3 through settlement (Sprint 23's scaffold review): a team key's paid opening, recorded `Paid` with a
 *          creator share of 0 (spec 1.0 §3.3, §5.1), run to a Split on the binary. Its share is 0 in the snapshot,
 *          `settle_creator_share` refuses it (`CreatorShareNotDue`), the creator gets no lamport but the two rents back
 *          at the close (a Split returns no prize and keeps the opening fee, as today), and the valve's slot the
 *          opening took is released at finalize (I7′), `open_campaigns` back to 0. Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { decodeEntry, entryAddress, SettleMode } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildFinalizeCampaign,
  buildResolveCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
  buildTallyLateJoins,
} from "@brot/sdk/tx";

import { BTC_PRICE, join, openedCampaign, readCampaign, readConfig } from "./flows";
import { openingWorld, rents } from "./opening";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, fundedWallet, send, setPriceAccount, setTime } from "./setup";

describe("a team key's paid campaign through a Split", () => {
  test("no creator share, the share refused, nothing to the creator but its rents, the valve released", async () => {
    const w = await openingWorld();
    const { campaign, vault } = await openedCampaign(w, w.team);
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{ creator: w.team.address, origin: P.Origin.Paid, tier: P.Tier.Loaf, creator_share_bps: 0 },
      opening_usd: 500n,
    });
    expect((await readConfig(w)).open_campaigns).toBe(1);

    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: P.SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * P.SOL }));

    // NO: the sponsored BTC/USD account published after the deadline, below the target (110% of the price).
    const deadline = readCampaign(w, campaign).deadline_at as bigint;
    setTime(w.client, deadline + 120n);
    const posted = {
      price: BTC_PRICE,
      conf: 0n,
      publishTime: deadline + 100n,
      postedSlot: w.client.svm.getClock().slot,
    };
    setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", posted);
    expectOk(await send(w, [buildResolveCampaign({ campaign, metricAccount: P.BTC_USD_ACCOUNT })]));
    for (const baker of [yes.address, no.address]) {
      const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, await entryAddress(campaign, baker)) });
      const tally = await buildTallyLateJoins({ campaign, baker, from: entry.joinsTallied, to: entry.joinCount });
      expectOk(await send(w, [tally]));
    }
    setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
    expectOk(await send(w, [await buildFinalizeCampaign({ campaign })]));
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{ settle_mode: SettleMode.Split, outcome: P.Outcome.No, creator_share: 0n, creator_share_from_fee: 0n },
    });
    expect((await readConfig(w)).open_campaigns).toBe(0);

    const creatorBefore = balance(w, w.team.address);
    for (const baker of [yes.address, no.address])
      expectOk(await send(w, [await buildSettleEntry({ campaign, baker })]));
    const share = await send(w, [await buildSettleCreatorShare({ campaign, creator: w.team.address })]);
    expectError(share, "CreatorShareNotDue");
    const prize = expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: w.team.address })]));
    expect(prize.events.find((e) => e.name === "PrizeSettled")?.data).toMatchObject({
      ...{ recipient: w.team.address, prizeReturned: 0n, openingFeeReturned: 0n },
    });
    const fee = expectOk(await send(w, [await buildCollectFee({ campaign })]));
    const kept = readCampaign(w, campaign).opening_fee_lamports as bigint;
    expect(fee.events.find((e) => e.name === "FeeCollected")?.data).toMatchObject({ openingFeeKept: kept });
    expect(balance(w, w.team.address)).toBe(creatorBefore);
    const question = readCampaign(w, campaign).question as Address;
    const close = await buildCloseCampaign({ campaign, rentPayer: w.team.address as Address, question });
    expectOk(await send(w, [close]));
    const rent = rents(w);
    // The three rents (Sprint 24: the question marker's too), and the three accounts empty (I6′).
    expect(balance(w, w.team.address) - creatorBefore).toBe(rent.campaign + rent.vault + rent.question);
    expect([balance(w, campaign), balance(w, vault), balance(w, question)]).toEqual([0n, 0n, 0n]);
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });
});
