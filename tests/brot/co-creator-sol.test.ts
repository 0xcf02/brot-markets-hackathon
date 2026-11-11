/**
 * Purpose: a SOL campaign's creator share with a co-creator, on the binary (V5-PROGRAM-SPEC 1.0.7 section 5.14; Sprint
 *          29b's review round, coordinator C2): at a split of 0, 10,000 and in between, the two parts add up to the
 *          share and each is paid at most once (I13); a part of zero moves nothing and settles with the other; a part
 *          that would leave the wallet below its rent-exempt minimum is reserved in the vault and claimed later
 *          (`ReserveNotClaimable` until then).
 * Version: 0.0.1
 * Sprint:  29b (the review round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, lamports, type KeyPairSigner } from "@solana/kit";

import { Currency, splitShare } from "@brot/sdk/read";
import { buildOpenCampaign, buildSettleCreatorShare } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import { openArgs } from "./opening";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";
import * as U from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

/** A SOL campaign with a co-creator at `shareBps` that NO won, finalized: two bakers of 1 SOL each. */
async function decided(w: U.UsdcWorld, co: KeyPairSigner, shareBps: number) {
  const a = openArgs(w);
  const kind = { tier: P.Tier.Loaf, kind: P.ReaderKind.PriceTouch, direction: P.Direction.Above, epoch: 0n };
  const args = { ...a, ...kind, expectedParamsVersion: 0, currency: Currency.Sol };
  const ix = await buildOpenCampaign({ creator: w.creator, args, coCreator: { signer: co, shareBps } });
  expectOk(await send(w, [ix]));
  const campaign = await P.campaignPda(a.id);
  const [no, yes] = [await fundedWallet(w, 5n), await fundedWallet(w, 5n)];
  expectOk(await join(w, no, campaign, { side: P.Side.No, amount: P.SOL }));
  expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: P.SOL }));
  await resolveNo(w, campaign);
  await tallyAndFinalize(w, campaign, [no.address, yes.address]);
  return campaign;
}

describe("a SOL creator share with a co-creator", () => {
  for (const bps of [0, 10_000, 3_000]) {
    test(`at ${bps} bps: the two parts are the share, each paid once (I13)`, async () => {
      const w = await U.usdcWorld();
      const co = await fundedWallet(w, 1n);
      const campaign = await decided(w, co, bps);
      const share = readCampaign(w, campaign).creator_share as bigint;
      const parts = splitShare(share, bps);
      const before = [balance(w, w.creator.address), balance(w, co.address)];
      const ix = await buildSettleCreatorShare({ campaign, creator: w.creator.address, coCreator: co.address });
      const paid = expectOk(await send(w, [ix]));
      expect(paid.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
        amount: parts.creator,
        coCreatorAmount: parts.coCreator,
      });
      const gained = [balance(w, w.creator.address) - before[0], balance(w, co.address) - before[1]];
      expect(gained).toEqual([parts.creator, parts.coCreator]);
      expect(gained[0] + gained[1]).toBe(share);
      expect(readCampaign(w, campaign)).toMatchObject({ creator_share_settled: true, co_creator_share_settled: true });
      expectError(await send(w, [ix]), "AlreadySettled");
    });
  }

  test("a co-creator's part below its wallet's rent minimum is reserved, then claimed once", async () => {
    const w = await U.usdcWorld();
    const co = await generateKeyPairSigner();
    const campaign = await decided(w, co, 1);
    const parts = splitShare(readCampaign(w, campaign).creator_share as bigint, 1);
    expect(parts.coCreator > 0n && parts.coCreator < w.client.svm.minimumBalanceForRentExemption(0n)).toBe(true);
    const ix = await buildSettleCreatorShare({ campaign, creator: w.creator.address, coCreator: co.address });
    const first = expectOk(await send(w, [ix]));
    expect(first.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: parts.creator,
      coCreatorAmount: 0n,
    });
    expect(readCampaign(w, campaign).co_creator_share_reserved).toBe(parts.coCreator);
    expectError(await send(w, [ix]), "ReserveNotClaimable");
    w.client.svm.airdrop(co.address, lamports(w.client.svm.minimumBalanceForRentExemption(0n)));
    const before = balance(w, co.address);
    const claimed = expectOk(await send(w, [ix]));
    expect(claimed.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: 0n,
      coCreatorAmount: parts.coCreator,
    });
    expect(balance(w, co.address) - before).toBe(parts.coCreator);
    expectError(await send(w, [ix]), "AlreadySettled");
  });
});
