/**
 * Purpose: a USDC campaign on the binary, from the opening to the sweep (Sprint 29, V5-PROGRAM-SPEC sections 5.13 and
 *          5.14): the opening in units with no Pyth price read and its token vault created, a co-creator signing,
 *          joins with Turbo from the bakers' ATAs, the USD value of a join its amount, the Split paid by
 *          `TransferChecked` from the token vault, the creator share split with the co-creator (I13), the fee and the
 *          close to the fee vault's token account, the sweep to the fee recipient's ATA; every unit accounted for.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { Currency, SettleMode, splitShare } from "@brot/sdk/read";
import { buildSweepFees } from "@brot/sdk/tx";

import { BrotError } from "./errors";
import { readCampaign, readConfig } from "./flows";
import { resolveNo } from "./free-openings";
import * as P from "./program";
import { balance, expectOk, fundedWallet, send } from "./setup";
import { ataOf, feeVaultTokenPda, tokenBalance } from "./usdc-kit";
import {
  closeIx,
  collectIx,
  fundUsdc,
  joinUsdc,
  openUsdc,
  prizeIx,
  settleEntryIx,
  shareIx,
  USD,
  usdcBaker,
  usdcOf,
  usdcWorld,
  vaultToken,
  vaultUnits,
} from "./usdc-support";
import { tallyAndFinalize } from "./vouchers";

describe("a USDC campaign, opened to swept", () => {
  test("the Loaf in units, a co-creator, a Split paid in USDC and every unit accounted for", async () => {
    const w = await usdcWorld();
    const co = await fundedWallet(w, 1n);
    const creatorBefore = await usdcOf(w, w.creator.address);
    const opened = await openUsdc(w, w.creator, { signer: co, shareBps: 3_000 });
    expectOk(opened.sent);
    const { campaign } = opened;
    const c0 = readCampaign(w, campaign);
    // US$500 at 85% to the prize, no price read; the minimum entry US$1; the V1 fields stored and announced.
    expect(c0).toMatchObject({
      currency: Currency.Usdc,
      opening_paid_lamports: 500n * USD,
      prize_lamports: 425n * USD,
    });
    expect(c0).toMatchObject({ min_entry_lamports: USD, opening_price: 0n, co_creator: co.address });
    expect(c0.co_creator_share_bps).toBe(3_000);
    expect(creatorBefore - (await usdcOf(w, w.creator.address))).toBe(500n * USD);
    expect(await vaultUnits(w, campaign)).toBe(500n * USD);
    const event = opened.sent.ok ? opened.sent.events.find((e) => e.name === "CampaignOpened")?.data : undefined;
    expect(event).toMatchObject({ currency: Currency.Usdc, co_creator_share_bps: 3_000 });

    const [a, b] = [w.baker, await usdcBaker(w)];
    const joined = expectOk(await joinUsdc(w, a, campaign, P.Side.No, 300n * USD, 15n * USD));
    expect(joined.events.find((e) => e.name === "EntryAdded")?.data).toMatchObject({
      usd_micros: 300n * USD,
      flags: 1,
    });
    expectOk(await joinUsdc(w, b, campaign, P.Side.Yes, 200n * USD, 10n * USD));
    expect(await vaultUnits(w, campaign)).toBe(1_025n * USD);

    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [a.address, b.address]);
    const c1 = readCampaign(w, campaign);
    expect(c1.settle_mode).toBe(SettleMode.Split);
    const paid: Record<string, bigint> = {};
    for (const baker of [a, b]) {
      const before = await usdcOf(w, baker.address);
      expectOk(await send(w, [await settleEntryIx(w, campaign, baker.address)]));
      paid[baker.address] = (await usdcOf(w, baker.address)) - before;
    }
    expect(paid[b.address]).toBe(0n);
    expect(paid[a.address] > 300n * USD).toBe(true);

    const share = c1.creator_share as bigint;
    const parts = splitShare(share, 3_000);
    const coAta = await ataOf(co.address, w.mint);
    await fundUsdc(w, co.address, 0n);
    const [creatorMid, coMid] = [await usdcOf(w, w.creator.address), tokenBalance(w, coAta)];
    const shared = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(shared.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: parts.creator,
      coCreator: co.address,
      coCreatorAmount: parts.coCreator,
    });
    expect((await usdcOf(w, w.creator.address)) - creatorMid).toBe(parts.creator);
    expect(tokenBalance(w, coAta) - coMid).toBe(parts.coCreator);
    expect(parts.creator + parts.coCreator).toBe(share);

    const feeToken = await feeVaultTokenPda(w.mint);
    expectOk(await send(w, [await collectIx(w, campaign)]));
    expectOk(await send(w, [await prizeIx(w, campaign, w.creator.address)]));
    const rentPayer = c1.rent_payer as string;
    const lamportsBefore = balance(w, rentPayer as never);
    const vaultTokenAt = await vaultToken(campaign);
    expectOk(await send(w, [await closeIx(w, campaign, rentPayer as never)]));
    expect(w.client.svm.getAccount(vaultTokenAt).exists).toBe(false);
    expect(balance(w, rentPayer as never) > lamportsBefore).toBe(true);
    // Every unit in: the opening and both entries with their Turbo; out: the bakers, the two creators, Brot's vault.
    const out = paid[a.address] + share + tokenBalance(w, feeToken);
    expect(out).toBe(1_025n * USD);

    // The sweep: refused while the fee recipient has no ATA (no reserve path), then every unit to it.
    const feeRecipient = (await readConfig(w)).fee_recipient as Address;
    const sweep = await buildSweepFees({ feeRecipient, usdc: w.usdc });
    const refused = await send(w, [sweep]);
    expect(refused.ok ? null : refused.code).toBe(BrotError.RecipientTokenUnusable);
    await fundUsdc(w, feeRecipient, 0n);
    const held = tokenBalance(w, feeToken);
    const swept = expectOk(await send(w, [sweep]));
    expect(swept.events.find((e) => e.name === "TokenFeesSwept")?.data).toMatchObject({ amount: held, mint: w.mint });
    expect([await usdcOf(w, feeRecipient), tokenBalance(w, feeToken)]).toEqual([held, 0n]);
  });
});
