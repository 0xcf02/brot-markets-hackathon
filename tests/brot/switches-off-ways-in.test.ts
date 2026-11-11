/**
 * Purpose: the USDC switch guards every way a USDC campaign or voucher comes in, not only the paid opening
 *          (V5-PROGRAM-SPEC section 6.1, sections 5.2, 5.3, 5.8 and 5.13): with USDC off and the feature it rides on
 *          (HOUSE, CREDITS, VOUCHER) on, a USDC `house_open_campaign`, a USDC `user_open_with_credit` and a USDC
 *          `voucher_load` are each refused `FeatureDisabled`, moving nothing (no SOL, no unit, no credit, no account);
 *          the same call in SOL, or with USDC on, goes through. The paid opening's refusal is usdc-refuses.test.ts's.
 *          And the kind switch at the credit opening (`ReaderKindNotOpen`), whose paid and house twins are
 *          open-campaign-kinds.test.ts's and house-open-refuses.test.ts's. Runs after the SBF build.
 * Version: 0.0.2 (the credit opening's kind switch)
 * Sprint:  35 (the v5 release candidate: a switched-off piece cannot be reached, its ways out never blocked)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenWithCredit, buildVoucherLoad } from "@brot/sdk/tx";

import { DEFAULT_SWITCHES } from "./config-defaults";
import { grant, readCredits } from "./free-openings";
import * as I from "./instructions";
import { openArgs } from "./opening";
import * as P from "./program";
import { balance, expectError, expectOk, send, type World } from "./setup";
import { ataOf, tokenBalance, vaultTokenPda } from "./usdc-kit";
import { fundUsdc, USD, usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";
import { switchesIx } from "./vouchers";

/** The six MVP features on (HOUSE, CREDITS and VOUCHER among them), USDC and CO_CREATOR off. */
const MVP_ONLY = 63;

/** A free opening's question on the default BTC/USD target, in USDC. */
function usdcQuestion(w: World) {
  const a = openArgs(w);
  const question = {
    ...{ id: a.id, kind: P.ReaderKind.PriceTouch, direction: P.Direction.Above, feedId: a.feedId },
    ...{ target: a.target, deadlineAt: a.deadlineAt, epoch: 0n, expectedParamsVersion: 0, currency: Currency.Usdc },
  };
  return { id: a.id, question };
}

/** Nothing at `at`: no lamports, no data. */
const absent = (w: World, at: Address) => {
  const account = w.client.svm.getAccount(at);
  return !account.exists || account.lamports === 0n;
};

/** Every account a refused opening could have touched: the payer's SOL and units, the campaign, vault and token vault. */
async function untouched(w: UsdcWorld, payer: Address, id: bigint) {
  const campaign = await P.campaignPda(id);
  const at = [campaign, await P.vaultPda(campaign), await vaultTokenPda(campaign)];
  return {
    sol: balance(w, payer),
    units: tokenBalance(w, await ataOf(payer, w.mint)),
    gone: at.map((a) => absent(w, a)),
  };
}

describe("the USDC switch off refuses every USDC way in (FeatureDisabled), moving nothing", () => {
  test("a USDC house opening with HOUSE on and USDC off is refused; with USDC on it opens", async () => {
    const w = await usdcWorld(MVP_ONLY);
    const { id, question } = usdcQuestion(w);
    const ix = await buildHouseOpenCampaign({ opener: w.opener, args: question, usdc: w.usdc });
    const before = await untouched(w, w.opener.address, id);
    expect(before.gone).toEqual([true, true, true]);
    expectError(await send(w, [ix]), "FeatureDisabled");
    expect(await untouched(w, w.opener.address, id)).toEqual(before);
    // The switch is the one gate: the same instruction lands once USDC is on.
    expectOk(await send(w, [await switchesIx(w.admin, V1_ON)]));
    expectOk(await send(w, [ix]));
    expect(absent(w, await P.campaignPda(id))).toBe(false);
  });

  test("a USDC credit opening with CREDITS on and USDC off is refused, its credit kept; with USDC on it opens", async () => {
    const w = await usdcWorld(MVP_ONLY);
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 2, batch: 0 }));
    const { id, question } = usdcQuestion(w);
    const args = { ...question, tier: P.Tier.Loaf };
    const ix = await buildOpenWithCredit({ creator: w.kol, args, usdc: w.usdc });
    const before = await untouched(w, w.kol.address, id);
    expectError(await send(w, [ix]), "FeatureDisabled");
    expect(await untouched(w, w.kol.address, id)).toEqual(before);
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 2, batch: 0 });
    expectOk(await send(w, [await switchesIx(w.admin, V1_ON)]));
    expectOk(await send(w, [ix]));
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 1 });
  });

  test("a USDC voucher load with VOUCHER on and USDC off is refused; a SOL voucher loads, and USDC on loads it", async () => {
    const w = await usdcWorld(MVP_ONLY);
    const loader = w.voucherAuthority;
    await fundUsdc(w, loader.address, 50n * USD);
    const ix = await buildVoucherLoad({ loader, baker: w.baker.address, lamports: 5n * USD, nonce: 0n, usdc: w.usdc });
    const voucher = await P.voucherPda(w.baker.address, 0n);
    const held = async () => [
      balance(w, loader.address),
      tokenBalance(w, await ataOf(loader.address, w.mint)),
      absent(w, voucher),
      absent(w, await vaultTokenPda(voucher)),
    ];
    const before = await held();
    expect(before.slice(1)).toEqual([50n * USD, true, true]);
    expectError(await send(w, [ix]), "FeatureDisabled");
    expect(await held()).toEqual(before);
    // VOUCHER itself is on: a SOL voucher at another nonce loads.
    const sol = await buildVoucherLoad({ loader, baker: w.baker.address, lamports: P.SOL, nonce: 1n });
    expectOk(await send(w, [sol]));
    expectOk(await send(w, [await switchesIx(w.admin, V1_ON)]));
    expectOk(await send(w, [ix]));
    expect(tokenBalance(w, await ataOf(loader.address, w.mint))).toBe(45n * USD);
  });
});

describe("a kind switched off refuses the credit opening too (ReaderKindNotOpen)", () => {
  test("a credit opening of a kind switched off is refused, its credit kept; switched on, it opens", async () => {
    const w = await usdcWorld(MVP_ONLY);
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 1, batch: 0 }));
    const { id, question } = usdcQuestion(w);
    const ix = await buildOpenWithCredit({
      creator: w.kol,
      args: { ...question, currency: Currency.Sol, tier: P.Tier.Loaf },
    });
    const off = { ...DEFAULT_SWITCHES, features_enabled: MVP_ONLY, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled & ~1 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    const sol = balance(w, w.kol.address);
    expectError(await send(w, [ix]), "ReaderKindNotOpen");
    expect(balance(w, w.kol.address)).toBe(sol);
    expect(absent(w, await P.campaignPda(id))).toBe(true);
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 1 });
    expectOk(
      await send(w, [await I.setSwitchesIx(w.admin, { ...off, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled })]),
    );
    expectOk(await send(w, [ix]));
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 0 });
  });
});
