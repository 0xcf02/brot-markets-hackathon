/**
 * Purpose: the V1 features' ways out are never blocked (V5-PROGRAM-SPEC section 6.1's end, I10′; sections 5.13 to 5.15):
 *          a USDC campaign with a co-creator, opened and joined with USDC and CO_CREATOR on, settles to the close with
 *          every feature switched off: its entries paid in units, `settle_creator_share` paying the creator and the
 *          co-creator their parts (I13), the fee and the close to the fee vault's token account, every unit accounted
 *          for. A Fornada created and its tickets bought with FORNADA on is settled, its tickets paid and the Fornada
 *          closed with every feature off (section 5.15: `fornada_settle`, `fornada_settle_ticket` and `fornada_close`
 *          read no switch). Each switch is shown off by a new use refused. Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  35 (the v5 release candidate: a switched-off piece cannot be reached, its ways out never blocked)
 */
import { describe, expect, test } from "bun:test";

import { SettleMode, splitShare } from "@brot/sdk/read";

import { DEFAULT_SWITCHES, readCampaign } from "./flows";
import {
  bought,
  closeIx,
  created,
  finalLeg,
  fornadaWorld,
  gone,
  openLegs,
  readFornada,
  settleIx,
  settleTicketIx,
  SOL,
  tryBuy,
} from "./fornada-kit";
import { resolveNo } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";
import { ataOf, feeVaultTokenPda, tokenBalance } from "./usdc-kit";
import {
  closeIx as closeUsdcIx,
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

/** Every feature off, the kinds as the kit's defaults. */
const ALL_OFF = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled, features_enabled: 0 };
const [YES, NO] = [P.Side.Yes, P.Side.No];

describe("every V1 feature switched off: what came in under them still settles", () => {
  test("a USDC campaign with a co-creator settles in units, both creators paid, and closes", async () => {
    const w = await usdcWorld();
    const co = await fundedWallet(w, 1n);
    const opened = await openUsdc(w, w.creator, { signer: co, shareBps: 3_000 });
    expectOk(opened.sent);
    const { campaign } = opened;
    const [a, b] = [w.baker, await usdcBaker(w)];
    expectOk(await joinUsdc(w, a, campaign, NO, 300n * USD));
    expectOk(await joinUsdc(w, b, campaign, YES, 200n * USD));
    expect(await vaultUnits(w, campaign)).toBe(1_000n * USD);

    expectOk(await send(w, [await I.setSwitchesIx(w.admin, ALL_OFF)]));
    // USDC and CO_CREATOR are off for a new opening.
    expectError((await openUsdc(w)).sent, "FeatureDisabled");

    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [a.address, b.address]);
    const c = readCampaign(w, campaign);
    expect([c.settle_mode, c.co_creator]).toEqual([SettleMode.Split, co.address]);
    const paidA = await usdcOf(w, a.address);
    expectOk(await send(w, [await settleEntryIx(w, campaign, a.address)]));
    const won = (await usdcOf(w, a.address)) - paidA;
    expect(won).toBeGreaterThan(300n * USD);
    const paidB = await usdcOf(w, b.address);
    expectOk(await send(w, [await settleEntryIx(w, campaign, b.address)]));
    expect((await usdcOf(w, b.address)) - paidB).toBe(0n);

    // CO_CREATOR off: the share still splits, each part to its own ATA (I13).
    const share = c.creator_share as bigint;
    const parts = splitShare(share, 3_000);
    await fundUsdc(w, co.address, 0n);
    const coAta = await ataOf(co.address, w.mint);
    const creatorMid = await usdcOf(w, w.creator.address);
    const shared = expectOk(await send(w, [await shareIx(w, campaign, w.creator.address, co.address)]));
    expect(shared.events.find((e) => e.name === "CreatorShareSettled")?.data).toMatchObject({
      amount: parts.creator,
      coCreator: co.address,
      coCreatorAmount: parts.coCreator,
    });
    expect([(await usdcOf(w, w.creator.address)) - creatorMid, tokenBalance(w, coAta)]).toEqual([
      parts.creator,
      parts.coCreator,
    ]);
    expect(parts.coCreator).toBeGreaterThan(0n);

    // USDC off: the fee, the prize and the close in units; every unit in is out.
    expectOk(await send(w, [await collectIx(w, campaign)]));
    expectOk(await send(w, [await prizeIx(w, campaign, w.creator.address)]));
    const vaultTokenAt = await vaultToken(campaign);
    expectOk(await send(w, [await closeUsdcIx(w, campaign, c.rent_payer as never)]));
    expect([w.client.svm.getAccount(vaultTokenAt).exists, balance(w, campaign)]).toEqual([false, 0n]);
    const feeUnits = tokenBalance(w, await feeVaultTokenPda(w.mint));
    expect(won + share + feeUnits).toBe(1_000n * USD);
  });

  test("a Fornada created and its tickets bought under FORNADA is settled, paid and closed with it off", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    const { fornada, vault } = await created(w, legs);
    const [ana, bia] = w.bakers;
    const winner = await bought(w, ana, fornada, legs, { picks: [NO, YES, NO], stake: SOL / 2n });
    const loser = await bought(w, bia, fornada, legs, { picks: [YES, YES, NO], stake: SOL / 4n });

    expectOk(await send(w, [await I.setSwitchesIx(w.admin, ALL_OFF)]));
    // FORNADA is off for a new ticket.
    expectError(
      (await tryBuy(w, bia, fornada, legs, { index: 1, picks: [NO, NO, NO], stake: SOL / 4n })).sent,
      "FeatureDisabled",
    );

    // Each leg final (its own way there is fornada-cycle.test.ts's); the settlement records the three and settles.
    finalLeg(w, legs[0], P.Outcome.No);
    finalLeg(w, legs[1], P.Outcome.Yes);
    finalLeg(w, legs[2], P.Outcome.No);
    expectOk(await send(w, [await settleIx(fornada, legs)]));
    const pool = readFornada(w, fornada).payout_pool as bigint;
    expect(readFornada(w, fornada)).toMatchObject({ status: 1, tickets_open: 2 });
    expect(pool).toBeGreaterThan(SOL / 2n);

    // The winning ticket takes the whole pool (it alone won), the losing one its rent; then the close.
    const before = [balance(w, ana.address), balance(w, winner.ticket)];
    expectOk(await send(w, [await settleTicketIx(fornada, ana.address)]));
    expect(balance(w, ana.address) - before[0]).toBe(pool + before[1]);
    const rent = balance(w, loser.ticket);
    const biaBefore = balance(w, bia.address);
    expectOk(await send(w, [await settleTicketIx(fornada, bia.address)]));
    expect(balance(w, bia.address) - biaBefore).toBe(rent);
    expect([gone(w, winner.ticket), gone(w, loser.ticket)]).toEqual([true, true]);
    expectOk(await send(w, [await closeIx(fornada, w.opener.address)]));
    expect([gone(w, fornada), gone(w, vault)]).toEqual([true, true]);
  });
});
