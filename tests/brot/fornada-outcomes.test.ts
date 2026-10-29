/**
 * Purpose: the Fornada's other outcomes on the binary (V5-PROGRAM-SPEC 1.0.9 section 5.15; Sprint 30): a voided leg
 *          drops out, so a ticket right on the other legs wins; every leg voided refunds every ticket its stake, no fee
 *          and no share, and a rollover received rolls on; the rollover cap, set by the admin, refunds what exceeds it to
 *          that Fornada's tickets pro rata to stake, Brot taking nothing more, and rolls over the cap. Runs after the SBF
 *          build.
 * Version: 0.1.1 (the review round: the cap fixed at creation, a later change of the config's cap ignored)
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_FORNADA_LIMITS, DEFAULT_LIMITS } from "./flows";
import {
  bought,
  closeIx,
  created,
  finalLeg,
  fornadaWorld,
  openLegs,
  readFornada,
  settleIx,
  settleTicketIx,
  SOL,
} from "./fornada-kit";
import * as I from "./instructions";
import * as P from "./program";
import { balance, expectOk, send } from "./setup";

const [YES, NO] = [P.Side.Yes, P.Side.No];
const { Yes, No, Void } = P.Outcome;

describe("the Fornada's outcomes", () => {
  test("a voided leg drops out: a ticket right on the other two wins", async () => {
    const w = await fornadaWorld();
    const [ana, bia] = w.bakers;
    const legs = await openLegs(w, 3);
    const { fornada } = await created(w, legs);
    await bought(w, ana, fornada, legs, { picks: [NO, YES, YES], stake: SOL / 2n });
    await bought(w, bia, fornada, legs, { picks: [NO, NO, NO], stake: SOL / 2n });
    [No, Void, Yes].forEach((outcome, i) => finalLeg(w, legs[i], outcome));
    const settled = expectOk(await send(w, [await settleIx(fornada, legs)]));
    expect(settled.events[0].data).toMatchObject({ outcome: 1, legs_void: 2, legs_yes: 4 });
    const pool = SOL - SOL / 20n - SOL / 100n;
    expect(readFornada(w, fornada)).toMatchObject({ payout_base: SOL / 2n, payout_pool: pool });
    const before = balance(w, ana.address);
    const paid = expectOk(await send(w, [await settleTicketIx(fornada, ana.address)]));
    expect(paid.events[0].data).toMatchObject({ eligible: true, payout: pool });
    expect(balance(w, ana.address) - before).toBe(pool + (paid.events[0].data.rent_returned as bigint));
  });

  test("every leg voided: every stake back, no fee, no share; a rollover received rolls on", async () => {
    const w = await fornadaWorld();
    const [ana] = w.bakers;
    // A first Fornada with no winner rolls 0.445 SOL into the second, whose legs are all voided.
    const legs1 = await openLegs(w, 3);
    const first = await created(w, legs1, { series: 3n });
    await bought(w, ana, first.fornada, legs1, { picks: [YES, YES, YES], stake: SOL / 2n });
    const legs2 = await openLegs(w, 3);
    const second = await created(w, legs2, { series: 3n });
    await bought(w, ana, second.fornada, legs2, { picks: [YES, NO, YES], stake: (3n * SOL) / 10n });
    for (const leg of legs1) finalLeg(w, leg, No);
    expectOk(await send(w, [await settleIx(first.fornada, legs1)]));
    expectOk(await send(w, [await settleTicketIx(first.fornada, ana.address)]));
    expectOk(await send(w, [await closeIx(first.fornada, w.opener.address, second.fornada)]));
    const rollover = (445n * SOL) / 1_000n;
    for (const leg of legs2) finalLeg(w, leg, Void);
    const feeVault = await P.feeVaultPda();
    const feeBefore = balance(w, feeVault);
    expectOk(await send(w, [await settleIx(second.fornada, legs2)]));
    expect(balance(w, feeVault)).toBe(feeBefore);
    expect(readFornada(w, second.fornada)).toMatchObject({
      ...{ outcome: 3, fee: 0n, house_share: 0n, rollover_in: rollover, rollover_out: rollover },
      ...{ payout_pool: (3n * SOL) / 10n, payout_base: (3n * SOL) / 10n },
    });
    const paid = expectOk(await send(w, [await settleTicketIx(second.fornada, ana.address)]));
    expect(paid.events[0].data).toMatchObject({ eligible: true, payout: (3n * SOL) / 10n });
  });

  test("the rollover cap, fixed at creation: what exceeds it goes back to the tickets pro rata, the cap rolls over", async () => {
    const w = await fornadaWorld();
    const [ana, bia] = w.bakers;
    const cap = SOL / 5n;
    const fornadaLimits = { ...DEFAULT_FORNADA_LIMITS, rollover_cap_lamports: cap };
    expectOk(await send(w, [await I.setLimitsIx(w.admin, DEFAULT_LIMITS, fornadaLimits)]));
    const legs = await openLegs(w, 3);
    const { fornada } = await created(w, legs);
    expect(readFornada(w, fornada).rollover_cap).toBe(cap);
    // The admin lifts the config's cap after the creation: this Fornada keeps its own [FD 2026-10-29].
    const lifted = { ...fornadaLimits, rollover_cap_lamports: 0n };
    expectOk(await send(w, [await I.setLimitsIx(w.admin, DEFAULT_LIMITS, lifted)]));
    await bought(w, ana, fornada, legs, { picks: [YES, YES, YES], stake: SOL / 2n });
    await bought(w, bia, fornada, legs, { picks: [YES, NO, YES], stake: (3n * SOL) / 10n });
    for (const leg of legs) finalLeg(w, leg, No);
    const settled = expectOk(await send(w, [await settleIx(fornada, legs)]));
    // 0.8 SOL staked, all lost: the fee 0.08, the share 0.008; of the 0.712 left, the cap rolls and 0.512 goes back.
    const excess = (512n * SOL) / 1_000n;
    expect(settled.events[0].data).toMatchObject({
      outcome: 2,
      rollover_out: cap,
      payout_pool: excess,
      rollover_cap: cap,
    });
    const payouts = [];
    for (const baker of [ana, bia]) {
      const paid = expectOk(await send(w, [await settleTicketIx(fornada, baker.address)]));
      payouts.push(paid.events[0].data.payout as bigint);
    }
    expect(payouts).toEqual([(32n * SOL) / 100n, (192n * SOL) / 1_000n]);
  });
});
