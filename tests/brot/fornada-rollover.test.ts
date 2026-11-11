/**
 * Purpose: the rollover on the binary (V5-PROGRAM-SPEC 1.0.9 section 5.15; Sprint 30): a Fornada with no winner keeps
 *          its pot, net of the fee and the house share, in its vault until an open Fornada of its series exists; its
 *          close refuses without one (`FornadaNextRequired`), into another series (`FornadaSeriesMismatch`) or a
 *          settled one (`FornadaNextNotOpen`), and a close with nothing to roll over takes none
 *          (`FornadaNextNotExpected`); then the rollover moves into the next Fornada's vault and books, and that
 *          Fornada's winners take it with the stakes, with no fee on it. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";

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
} from "./fornada-kit";
import * as P from "./program";
import { balance, expectError, expectOk, send } from "./setup";

const [YES, NO] = [P.Side.Yes, P.Side.No];

describe("the rollover", () => {
  test("no winner: the pot waits, then rolls into an open Fornada of its series, whose winners take it", async () => {
    const w = await fornadaWorld();
    const [ana, bia] = w.bakers;
    const legs1 = await openLegs(w, 3);
    const first = await created(w, legs1, { series: 5n });
    await bought(w, ana, first.fornada, legs1, { picks: [YES, YES, YES], stake: SOL / 2n });
    for (const leg of legs1) finalLeg(w, leg, P.Outcome.No);
    expectOk(await send(w, [await settleIx(first.fornada, legs1)]));
    // 10% of the 0.5 SOL that lost and 1% of it: 0.445 SOL roll over.
    const rollover = (445n * SOL) / 1_000n;
    expect(readFornada(w, first.fornada)).toMatchObject({ outcome: 2, payout_pool: 0n, rollover_out: rollover });
    const ticket = expectOk(await send(w, [await settleTicketIx(first.fornada, ana.address)]));
    // With no winner every ticket shares the cap's refund, none here (no cap): eligible, and paid nothing.
    expect(ticket.events[0].data).toMatchObject({ eligible: true, payout: 0n });
    expectError(await send(w, [await closeIx(first.fornada, w.opener.address)]), "FornadaNextRequired");

    // Another series, then a settled Fornada of this series, are refused; an open one takes the rollover.
    const other = await created(w, await openLegs(w, 3), { series: 6n });
    expectError(
      await send(w, [await closeIx(first.fornada, w.opener.address, other.fornada)]),
      "FornadaSeriesMismatch",
    );
    const legs2 = await openLegs(w, 3);
    const settledOne = await created(w, legs2, { series: 5n });
    for (const leg of legs2) finalLeg(w, leg, P.Outcome.No);
    expectOk(await send(w, [await settleIx(settledOne.fornada, legs2)]));
    expectError(
      await send(w, [await closeIx(first.fornada, w.opener.address, settledOne.fornada)]),
      "FornadaNextNotOpen",
    );
    expectError(
      await send(w, [await closeIx(settledOne.fornada, w.opener.address, other.fornada)]),
      "FornadaNextNotExpected",
    );
    expectOk(await send(w, [await closeIx(settledOne.fornada, w.opener.address)]));

    const legs3 = await openLegs(w, 3);
    const next = await created(w, legs3, { series: 5n });
    const vaultBefore = balance(w, next.vault);
    const closed = expectOk(await send(w, [await closeIx(first.fornada, w.opener.address, next.fornada)]));
    expect(closed.events[0].data).toMatchObject({ next_fornada: next.fornada, rollover_sent: rollover });
    expect(balance(w, next.vault) - vaultBefore).toBe(rollover);
    expect(readFornada(w, next.fornada).rollover_in).toBe(rollover);
    expect([gone(w, first.fornada), gone(w, first.vault)]).toEqual([true, true]);

    // The next Fornada's winner takes its rollover with the stakes; the fee is on the losing stakes alone.
    await bought(w, ana, next.fornada, legs3, { picks: [NO, NO, NO], stake: SOL / 2n });
    await bought(w, bia, next.fornada, legs3, { picks: [YES, NO, NO], stake: SOL / 2n });
    for (const leg of legs3) finalLeg(w, leg, P.Outcome.No);
    expectOk(await send(w, [await settleIx(next.fornada, legs3)]));
    const [fee, share] = [SOL / 20n, SOL / 100n];
    expect(readFornada(w, next.fornada)).toMatchObject({
      ...{ outcome: 1, fee, house_share: share, rollover_out: 0n },
      payout_pool: SOL + rollover - fee - share,
    });
    const before = balance(w, ana.address);
    expectOk(await send(w, [await settleTicketIx(next.fornada, ana.address)]));
    const rent = balance(w, ana.address) - before - (SOL + rollover - fee - share);
    expect(rent > 0n && rent < SOL / 100n).toBe(true);
  });
});
