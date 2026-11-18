/**
 * Purpose: P-1 in units through the binary (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; Sprint 45's fix round, red team
 *          L-5, coordinator L-6): a paid USDC kind 0 campaign with a baker and a sponsor's sealed entry, voided by a stale
 *          feed. At the byte's 0 Brot keeps the opening fee (`collect_fee`'s token move) and the sealed fee (to the fee
 *          vault's token account); at 1 the opening fee goes back with the prize to the creator's token account and the
 *          sealed fee to the sponsor's. The SOL twin is `p1-sites.test.ts`. Needs the SBF build (devnet).
 *          Filter: `bun test tests/ -t "P-1 in units"`.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildOpenCampaign,
  buildSettleEntry,
  buildSettlePrize,
  buildSettleSealedFee,
  buildSponsorJoinCampaign,
} from "@brot/sdk/tx";

import { readCampaign, readConfig } from "./flows";
import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import { openArgs } from "./opening";
import { P1_BYTE } from "./p1-support";
import * as P from "./program";
import { resolve } from "./sealed-flows";
import { accountData, expectOk, send } from "./setup";
import { ataOf, feeVaultTokenPda, tokenBalance } from "./usdc-kit";
import { joinUsdc, USD, usdcBaker, usdcWorld, type UsdcWorld } from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

/** A USDC world with P-1's switch at `on`, a paid USDC campaign (the Loaf, BTC/USD), a sealed entry and a join. */
async function voided(on: 0 | 1) {
  const w = await usdcWorld();
  expectOk(await send(w, [await I.setFormatsIx(w.admin, { ...defaultFormats(), price_failure_house: on === 1 })]));
  const expectedParamsVersion = Number((await readConfig(w)).params_version);
  const a = openArgs(w, { maxLamports: 500n * USD });
  const args = { ...a, tier: P.Tier.Loaf, kind: 0, direction: 0, epoch: 0n, expectedParamsVersion };
  const open = await buildOpenCampaign({
    creator: w.creator,
    args: { ...args, currency: Currency.Usdc },
    usdc: w.usdc,
  });
  expectOk(await send(w, [open]));
  const campaign = await P.campaignPda(a.id);
  expect(accountData(w, campaign)[P1_BYTE]).toBe(on);
  const sponsor = await usdcBaker(w);
  const sealed = await buildSponsorJoinCampaign({
    sponsor,
    campaign,
    metricAccount: P.BTC_USD_ACCOUNT,
    side: P.Side.No,
    entryUsd: 500n,
    maxLamports: 500n * USD,
    minReturnBps: 0,
    expectedEntryTotal: 0n,
    expectedParamsVersion,
    joinIndex: 0,
    usdc: w.usdc,
  });
  expectOk(await send(w, [sealed]));
  expectOk(await joinUsdc(w, w.baker, campaign, P.Side.Yes, 10n * USD));
  await resolve(w, campaign, "stale");
  await tallyAndFinalize(w, campaign, [sponsor.address, w.baker.address]);
  return { w, campaign, sponsor: sponsor.address };
}

/** What each token account gained from `act`. */
async function gained(w: UsdcWorld, owners: Address[], act: () => Promise<unknown>) {
  const atas = await Promise.all(owners.map((o) => (o === "fee" ? feeVaultTokenPda(w.mint) : ataOf(o, w.mint))));
  const before = atas.map((at) => tokenBalance(w, at));
  await act();
  return atas.map((at, i) => tokenBalance(w, at) - before[i]!);
}

async function settledUnits(on: 0 | 1) {
  const { w, campaign, sponsor } = await voided(on);
  const c = readCampaign(w, campaign);
  const usdc = w.usdc;
  for (const baker of [sponsor, w.baker.address])
    expectOk(await send(w, [await buildSettleEntry({ campaign, baker, usdc })]));
  const ok = async (ix: Promise<Parameters<typeof send>[1][number]>) => expectOk(await send(w, [await ix]));
  const [kept] = await gained(w, ["fee" as Address], () => ok(buildCollectFee({ campaign, usdc })));
  const [back] = await gained(w, [w.creator.address], () =>
    ok(buildSettlePrize({ campaign, recipient: w.creator.address, usdc })),
  );
  const sealed = await gained(w, [sponsor, "fee" as Address], () =>
    ok(buildSettleSealedFee({ campaign, sponsor, usdc })),
  );
  const question = c.question as Address;
  await ok(buildCloseCampaign({ campaign, rentPayer: w.creator.address, question, usdc }));
  return { kept, back, sealed, prize: c.prize_lamports as bigint, fee: c.opening_fee_lamports as bigint };
}

describe("P-1 in units through the binary", () => {
  test("a USDC campaign voided by a stale feed: Brot keeps both fees at 0, both go back at 1", async () => {
    const [zero, one] = [await settledUnits(0), await settledUnits(1)];
    const sealedFee = 50n * USD;
    expect(zero.fee).toBeGreaterThan(0n);
    expect([zero.kept, zero.back, zero.sealed]).toEqual([zero.fee, zero.prize, [0n, sealedFee]]);
    expect([one.kept, one.back, one.sealed]).toEqual([0n, one.prize + one.fee, [sealedFee, 0n]]);
  });
});
