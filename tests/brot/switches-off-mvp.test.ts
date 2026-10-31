/**
 * Purpose: the MVP features' ways out are never blocked (V5-PROGRAM-SPEC section 6.1's end, I10′; section 5.12): what
 *          was added, joined or loaded under SPONSOR, SEEDER, TURBO, VOUCHER and CREDITS settles to the close after
 *          every feature is switched off (`features_enabled` 0) and the campaign's own kind with it (`kinds_enabled`
 *          without PriceTouch). One SOL campaign holds a third party's prize, a seeder's entry, a Turbo join and a
 *          voucher spent as an entry: it resolves, finalizes, pays the seeder, the Turbo and the voucher's baker,
 *          settles the prize back to its sponsor (`settle_sponsor_prize`) and closes. A credit campaign settles with
 *          its KOL's share and closes, and another is cancelled by its KOL. Each switch is shown off by a new use
 *          refused. The HOUSE way out is house-settlement.test.ts's, the CREDITS record's close credits-close.test.ts's
 *          and the voucher's reclaim voucher-reclaim.test.ts's. Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  35 (the v5 release candidate: a switched-off piece cannot be reached, its ways out never blocked)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { decodeCampaign, decodeEntry, entryAddress, entryOwed, SettleMode } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCollectFee,
  buildCreatorCancelCampaign,
  buildSettleCreatorShare,
  buildSettleEntry,
  buildSettlePrize,
} from "@brot/sdk/tx";

import { DEFAULT_SWITCHES, join, readCampaign } from "./flows";
import { creditOpened, grant, resolveNo, rolesWorld, tryCreditOpen } from "./free-openings";
import * as I from "./instructions";
import { tryOpen } from "./opening";
import { addPrize, prizeWorld } from "./prizes";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, fundedWallet, send, type World } from "./setup";
import { closed, settled } from "./sponsor-settle-support";
import { settledTurbo, surcharge, turboJoin } from "./turbo-support";
import { load, opened, seed, seederCost, spend, tallyAndFinalize } from "./vouchers";

const SOL = P.SOL;
/** Every feature off, and the kind every campaign here is opened under (PriceTouch) off with them. */
const ALL_OFF = {
  kinds_enabled: DEFAULT_SWITCHES.kinds_enabled & ~(1 << P.ReaderKind.PriceTouch),
  features_enabled: 0,
};

/** Settles `baker`'s entry: it gets the SDK's `entryOwed` and its Entry's rent. Returns what it was owed. */
async function paid(w: World, campaign: Address, baker: Address) {
  const c = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
  const at = await entryAddress(campaign, baker);
  const owed = entryOwed(c, decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, at) }));
  const [rent, before] = [balance(w, at), balance(w, baker)];
  expectOk(await send(w, [await buildSettleEntry({ campaign, baker })]));
  expect([balance(w, baker) - before, balance(w, at)]).toEqual([owed.amount + rent, 0n]);
  return owed;
}

/** The creator's share (a Split), the fee and the prize's flag, each to the creator the campaign stores. */
async function creatorSteps(w: World, campaign: Address, creator: Address) {
  if (readCampaign(w, campaign).settle_mode === SettleMode.Split)
    expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator })]));
  expectOk(await send(w, [await buildCollectFee({ campaign })]));
  expectOk(await send(w, [await buildSettlePrize({ campaign, recipient: creator })]));
}

describe("every MVP feature and the campaign's kind switched off: what came in under them still settles", () => {
  test("a sponsor prize, a seeder entry, a Turbo join and a voucher entry resolve, settle and close", async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    const [seeder, voucherBaker, loser] = [await fundedWallet(w), await fundedWallet(w), await fundedWallet(w)];
    // Under the switches on: the prize, the seeder, the Turbo and the voucher, all on NO; a plain loser on YES.
    expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    const seederPaid = seederCost(w, 500n);
    expectOk(await seed(w, seeder, campaign, 500n, { side: P.Side.No }));
    expectOk(await turboJoin(w, w.baker, campaign, P.Side.No, SOL));
    expectOk(await load(w, w.voucherAuthority, voucherBaker.address, SOL));
    expectOk(await spend(w, voucherBaker, campaign, { side: P.Side.No }));
    expectOk(await join(w, loser, campaign, { side: P.Side.Yes, amount: 2n * SOL }));
    expect(readCampaign(w, campaign)).toMatchObject({ sponsors_open: 1, seeder_no: seederPaid, voucher_no: SOL });
    expect(readCampaign(w, campaign).turbo_no).toBe(surcharge(SOL));

    expectOk(await send(w, [await I.setSwitchesIx(w.admin, ALL_OFF)]));
    // Each switch is off for a new use: a prize, a seeder, a Turbo, a voucher's load, an opening of the kind.
    expectError(await addPrize(w, w.second, campaign, 500n), "FeatureDisabled");
    expectError(await seed(w, await fundedWallet(w), campaign, 500n), "FeatureDisabled");
    const turbo = { side: P.Side.No, amount: SOL, maxTurboLamports: surcharge(SOL) };
    expectError(await join(w, await fundedWallet(w), campaign, turbo), "FeatureDisabled");
    expectError(await load(w, w.voucherAuthority, loser.address, SOL), "FeatureDisabled");
    expectError((await tryOpen(w, w.creator)).sent, "ReaderKindNotOpen");

    // The kind off: resolution never reads it (section 5.12); review, tally and the snapshot run.
    await resolveNo(w, campaign);
    const bakers = [seeder, w.baker, voucherBaker, loser].map((b) => b.address);
    await tallyAndFinalize(w, campaign, bakers);
    expect(readCampaign(w, campaign)).toMatchObject({ outcome: P.Outcome.No, settle_mode: SettleMode.Split });

    // SEEDER: the seeder's winning entry pays it more than it put in.
    expect((await paid(w, campaign, seeder.address)).amount).toBeGreaterThan(seederPaid);
    // TURBO: the winner gets its pot payout and at least its own Turbo back.
    expect(await settledTurbo(w, campaign, w.baker.address)).toBeGreaterThanOrEqual(surcharge(SOL));
    // VOUCHER: a winning voucher entry is its baker's win; no principal to the fee vault.
    const voucherWin = await paid(w, campaign, voucherBaker.address);
    expect([voucherWin.amount > SOL, voucherWin.voucherToFee]).toEqual([true, 0n]);
    expect((await paid(w, campaign, loser.address)).amount).toBe(0n);

    // SPONSOR: the creator's steps, then `settle_sponsor_prize` (a Split returns no pot part), then the close.
    await creatorSteps(w, campaign, w.creator.address);
    expect(await settled(w, campaign, w.sponsor)).toBe(0n);
    expect(readCampaign(w, campaign).sponsors_open).toBe(0);
    await closed(w, campaign);
  });

  test("a credit campaign settles with its KOL's share and closes; another is cancelled by its KOL", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 3, batch: 0 }));
    const { campaign, vault } = await creditOpened(w, w.kol);
    const spare = await creditOpened(w, w.kol);
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * SOL }));

    expectOk(await send(w, [await I.setSwitchesIx(w.admin, ALL_OFF)]));
    expectError((await tryCreditOpen(w, w.kol)).sent, "FeatureDisabled");
    expectError(await grant(w, w.authority, w.kol.address, { loaf: 5, expectedRevision: 1 }), "FeatureDisabled");

    // The creator's cancel of a credit campaign with no entry, CREDITS off.
    const kol = w.kol;
    const cancel = await buildCreatorCancelCampaign({ canceller: kol, campaign: spare.campaign });
    const cancelled = expectOk(await send(w, [cancel])).events.find((e) => e.name === "CampaignCancelled")?.data;
    expect(cancelled).toMatchObject({ origin: P.Origin.Credit, credit_burned: true });
    expect(readCampaign(w, spare.campaign)).toMatchObject({ status: P.Status.Settled, settle_mode: SettleMode.Refund });

    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [yes.address, no.address]);
    const share = readCampaign(w, campaign).creator_share as bigint;
    expect(share).toBeGreaterThan(0n);
    expect((await paid(w, campaign, no.address)).amount).toBeGreaterThan(2n * SOL);
    expect((await paid(w, campaign, yes.address)).amount).toBe(0n);
    const before = balance(w, kol.address);
    await creatorSteps(w, campaign, kol.address);
    expect(balance(w, kol.address) - before).toBe(share);
    const question = readCampaign(w, campaign).question as Address;
    expectOk(await send(w, [await buildCloseCampaign({ campaign, rentPayer: kol.address, question })]));
    expect([balance(w, campaign), balance(w, vault)]).toEqual([0n, 0n]);
  });
});
