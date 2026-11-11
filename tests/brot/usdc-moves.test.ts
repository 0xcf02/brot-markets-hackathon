/**
 * Purpose: every other USDC money path on the binary (Sprint 29, V5-PROGRAM-SPEC section 5.13): a seeder's entry and an
 *          added prize at `usd × 10^6` units with no price read, the prize's two parts returned on a void; a sealed
 *          entry, its fee held in the SealedFee's own token account and sent to the fee vault's; a USDC voucher
 *          loaded, spent and reclaimed through its token account; the house and credit openings creating their token
 *          vault. Each move checked against the token balances. A unit sent by hand to a SealedFee's or a voucher's
 *          token account holds nothing back: it goes to the fee vault's, or to the campaign's token vault.
 * Version: 0.0.2 (Sprint 29's review: the units sent by hand)
 * Sprint:  29 (USDC and co-creators)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import {
  buildHouseOpenCampaign,
  buildJoinWithVoucher,
  buildSeederJoinCampaign,
  buildSettleSealedFee,
  buildSettleSponsorPrize,
  buildSponsorAddPrize,
  buildSponsorJoinCampaign,
  buildVoucherLoad,
  buildVoucherReclaim,
} from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import { openArgs } from "./opening";
import * as P from "./program";
import { expectOk, now, send, setTime } from "./setup";
import { ataOf, feeVaultTokenPda, setTokenAccount, tokenBalance, vaultTokenPda } from "./usdc-kit";
import { openUsdc, USD, usdcBaker, usdcOf, usdcWorld, vaultUnits } from "./usdc-support";
import { resolveVoid, tallyAndFinalize, validityIx } from "./vouchers";

const metric = P.BTC_USD_ACCOUNT;

describe("the other USDC money paths", () => {
  test("a seeder's US$500 and an added US$600 in units; on a void the prize's two parts go back whole", async () => {
    const w = await usdcWorld();
    const { campaign } = await openUsdc(w);
    const seeder = await usdcBaker(w);
    const seed = { side: P.Side.Yes, usd: 500n, maxLamports: 500n * USD, minReturnBps: 0, expectedEntryTotal: 0n };
    const seeded = expectOk(
      await send(w, [
        await buildSeederJoinCampaign({
          seeder,
          campaign,
          metricAccount: metric,
          ...seed,
          expectedParamsVersion: 0,
          joinIndex: 0,
          usdc: w.usdc,
        }),
      ]),
    );
    expect(seeded.events.find((e) => e.name === "EntryAdded")?.data).toMatchObject({
      amount: 500n * USD,
      usd_micros: 500n * USD,
    });
    const patron = await usdcBaker(w);
    const before = await usdcOf(w, patron.address);
    const add = { usd: 600n, maxLamports: 600n * USD, expectedParamsVersion: 0, usdc: w.usdc };
    expectOk(await send(w, [await buildSponsorAddPrize({ sponsor: patron, campaign, ...add })]));
    expect(before - (await usdcOf(w, patron.address))).toBe(600n * USD);
    expect(await vaultUnits(w, campaign)).toBe(1_600n * USD);
    await resolveVoid(w, campaign);
    await tallyAndFinalize(w, campaign, [seeder.address]);
    expectOk(await send(w, [await buildSettleSponsorPrize({ campaign, sponsor: patron.address, usdc: w.usdc })]));
    expect(await usdcOf(w, patron.address)).toBe(before);
  });

  test("a sealed entry in units: the entry to the pot, the fee held in the SealedFee's token account, then Brot's", async () => {
    const w = await usdcWorld();
    const { campaign } = await openUsdc(w);
    const sponsor = await usdcBaker(w);
    const sealed = {
      side: P.Side.No,
      entryUsd: 500n,
      maxLamports: 500n * USD,
      minReturnBps: 0,
      expectedEntryTotal: 0n,
    };
    const ix = await buildSponsorJoinCampaign({
      sponsor,
      campaign,
      metricAccount: metric,
      ...sealed,
      expectedParamsVersion: 0,
      joinIndex: 0,
      usdc: w.usdc,
    });
    expectOk(await send(w, [ix]));
    const sealedFee = await P.sealedFeePda(campaign, sponsor.address);
    const held = tokenBalance(w, await vaultTokenPda(sealedFee));
    expect(held).toBe(50n * USD);
    expect(await vaultUnits(w, campaign)).toBe(950n * USD);
    expectOk(await (await import("./usdc-support")).joinUsdc(w, w.baker, campaign, P.Side.Yes, 10n * USD));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [sponsor.address, w.baker.address]);
    const feeToken = await feeVaultTokenPda(w.mint);
    const brot = tokenBalance(w, feeToken);
    // A unit sent by hand to the SealedFee's token account: anyone can, and it must not hold the close back.
    setTokenAccount(w.client, await vaultTokenPda(sealedFee), w.mint, sealedFee, held + 1n);
    expectOk(await send(w, [await buildSettleSealedFee({ campaign, sponsor: sponsor.address, usdc: w.usdc })]));
    expect(tokenBalance(w, feeToken) - brot).toBe(held + 1n);
    expect(w.client.svm.getAccount(await vaultTokenPda(sealedFee)).exists).toBe(false);
  });

  test("a USDC voucher: loaded from the authority's units, spent on a USDC campaign, another reclaimed once expired", async () => {
    const w = await usdcWorld();
    const authority = w.voucherAuthority;
    await (await import("./usdc-support")).fundUsdc(w, authority.address, 50n * USD);
    for (const nonce of [0n, 1n])
      expectOk(
        await send(w, [
          await buildVoucherLoad({
            loader: authority,
            baker: w.baker.address,
            lamports: 5n * USD,
            nonce,
            usdc: w.usdc,
          }),
        ]),
      );
    expect(await usdcOf(w, authority.address)).toBe(40n * USD);
    const { campaign } = await openUsdc(w);
    const spend = {
      ...{ baker: w.baker, campaign, metricAccount: metric, nonce: 0n, loader: authority.address },
      ...{ side: P.Side.Yes, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, usdc: w.usdc },
    };
    // A unit sent by hand to the voucher's token account: the voucher is still spent, the unit into the campaign's vault.
    const first = await P.voucherPda(w.baker.address, 0n);
    setTokenAccount(w.client, await vaultTokenPda(first), w.mint, first, 5n * USD + 1n);
    const used = expectOk(await send(w, [await buildJoinWithVoucher(spend)]));
    expect(used.events.find((e) => e.name === "VoucherUsed")?.data).toMatchObject({ amount: 5n * USD });
    expect(await vaultUnits(w, campaign)).toBe(505n * USD + 1n);
    expect(w.client.svm.getAccount(await vaultTokenPda(first)).exists).toBe(false);
    const voucher = await P.voucherPda(w.baker.address, 1n);
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    setTime(w.client, now(w.client) + 61n * 86_400n);
    const reclaim = { voucher, loader: authority.address, usdc: { ...w.usdc, toFeeVault: false } };
    expectOk(await send(w, [await buildVoucherReclaim(reclaim)]));
    expect(await usdcOf(w, authority.address)).toBe(45n * USD);
    expect(w.client.svm.getAccount(await vaultTokenPda(voucher)).exists).toBe(false);
  });

  test("a USDC house opening creates its token vault and pays nothing", async () => {
    const w = await usdcWorld();
    const a = openArgs(w);
    const args = {
      ...a,
      kind: P.ReaderKind.PriceTouch,
      direction: P.Direction.Above,
      epoch: 0n,
      expectedParamsVersion: 0,
    };
    const ix = await buildHouseOpenCampaign({
      opener: w.opener,
      args: { ...args, currency: Currency.Usdc },
      usdc: w.usdc,
    });
    expectOk(await send(w, [ix]));
    const campaign = await P.campaignPda(a.id);
    expect(readCampaign(w, campaign)).toMatchObject({ currency: Currency.Usdc, origin: 2, min_entry_lamports: USD });
    expect([await vaultUnits(w, campaign), tokenBalance(w, await ataOf(w.opener.address, w.mint))]).toEqual([0n, 0n]);
    expect(w.client.svm.getAccount(await vaultTokenPda(campaign as Address)).exists).toBe(true);
  });
});
