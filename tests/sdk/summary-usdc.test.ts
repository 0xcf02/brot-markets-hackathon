/**
 * Purpose: the signed-bytes summary of a USDC move names every term its bytes bind (Sprint 29's review: the USDC
 *          words had replaced the SOL ones and dropped them): a USDC join's side, return bound and entry total; a
 *          USDC opening's question, deadline and co-creator with its split; a USDC voucher join's side; each amount in
 *          USDC, what can leave the token account counted in `unitsAtMost` and no SOL but rents.
 *          Filter: `bun test tests/ -t "a USDC move's summary"`.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators, switched off)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { Currency, decodeCampaign, Side, USDC_MAINNET_MINT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { openedCampaign } from "../brot/flows";
import { openArgs, openingWorld } from "../brot/opening";
import * as P from "../brot/program";
import { accountData } from "../brot/setup";

const usdc = { mint: USDC_MAINNET_MINT };
const USD = 1_000_000n;

describe("a USDC move's summary", () => {
  test("a USDC join names its side, its return bound and its entry total, in USDC", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    const stored = {
      ...decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) }),
      currency: Currency.Usdc,
    };
    const context = { campaigns: new Map([[campaign as string, stored]]) };
    const [baker, loader] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
    const terms = { campaign, metricAccount: P.BTC_USD_ACCOUNT, side: Side.No, minReturnBps: 250, joinIndex: 0 };
    const joined = await T.buildJoinCampaign({
      baker,
      ...terms,
      amount: 20n * USD,
      expectedEntryTotal: 5n * USD,
      usdc,
    });
    const spent = await T.buildJoinWithVoucher({
      ...{ baker, ...terms, nonce: 3n, loader: loader.address, expectedEntryTotal: 0n, usdc },
    });
    const read = T.summarizeInstructions([joined, spent], { context });
    expect(read.trusted).toBe(true);
    expect(read.lamportsAtMost).toBe(0n);
    const [join, voucher] = read.items;
    expect(join.unitsAtMost).toBe(20n * USD);
    expect(join.text).toContain(`Join USDC campaign ${campaign}`);
    expect(join.text).toContain("on NO with 20 USDC");
    expect(join.text).toContain("refused if the return estimate is below 2.50% or the entry total is not 5 USDC");
    expect(join.text).not.toContain(" SOL from");
    expect(voucher.text).toContain(`Spend USDC voucher`);
    expect(voucher.text).toContain("on NO: the whole voucher joins the pot");
  });

  test("a USDC opening names its question, its deadline and its co-creator with the split", async () => {
    const w = await openingWorld();
    const co = await generateKeyPairSigner();
    const kind = { tier: P.Tier.Loaf, kind: P.ReaderKind.PriceTouch, direction: P.Direction.Above, epoch: 0n };
    const args = {
      ...openArgs(w),
      ...kind,
      expectedParamsVersion: 0,
      currency: Currency.Usdc,
      maxLamports: 500n * USD,
    };
    const ix = await T.buildOpenCampaign({
      creator: w.creator,
      args,
      usdc,
      coCreator: { signer: co, shareBps: 3_000 },
    });
    const item = T.summarizeInstructions([ix]).items[0];
    expect(item.trusted).toBe(true);
    expect(item).toMatchObject({ lamportsAtMost: 0n, unitsAtMost: 500n * USD });
    expect(item.text).toContain(`Open USDC campaign #${args.id} on the price of Crypto.BTC/USD`);
    expect(item.text).toContain(", deadline ");
    expect(item.text).toContain("at most 500 USDC");
    expect(item.text).toContain(`with co-creator ${co.address}, who signs too and takes 3000 bps (30.00%)`);
  });
});
