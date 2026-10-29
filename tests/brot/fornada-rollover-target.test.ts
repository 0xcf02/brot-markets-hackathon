/**
 * Purpose: the rollover's target on the binary (V5-PROGRAM-SPEC 1.0.9 section 5.15, Sprint 30's review round,
 *          [FD 2026-10-29]): a Fornada's rollover goes only to a Fornada still selling tickets
 *          (`FornadaNextTicketsClosed`), created at or after the source settled (`FornadaNextBeforeSettle`), with no
 *          leg recorded (`FornadaNextLegRecorded`); without one the rollover waits in the source's vault, untouched.
 *          A retired series: the admin, signing a week after the source settled (`FornadaRetireTooSoon`, `NotAdmin`
 *          for anyone else), routes it to such a Fornada of another series; the same target rules hold, the money
 *          stays with the bakers and Brot takes nothing more. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada), the review round
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { FORNADA } from "@brot/sdk/read";

import { houseOpened } from "./free-openings";
import {
  bought,
  closeIx,
  created,
  finalLeg,
  type FornadaWorld,
  fornadaWorld,
  gone,
  openLegs,
  readFornada,
  settleIx,
  settleTicketIx,
  SOL,
} from "./fornada-kit";
import * as P from "./program";
import { balance, expectError, expectOk, now, send, setTime } from "./setup";

const YES = P.Side.Yes;
/** 10% of the 0.5 SOL that lost and 1% of it: what a lone losing ticket of 0.5 SOL leaves to roll over. */
const ROLLOVER = (445n * SOL) / 1_000n;

/** A Fornada of `series` with one ticket on YES, YES, YES, its legs all final on NO: settling it rolls over. */
async function losing(w: FornadaWorld, series: bigint) {
  const legs = await openLegs(w, 3);
  const made = await created(w, legs, { series });
  await bought(w, w.bakers[0], made.fornada, legs, { picks: [YES, YES, YES], stake: SOL / 2n });
  for (const leg of legs) finalLeg(w, leg, P.Outcome.No);
  return { ...made, legs };
}

/** Settles `source` and its ticket; its pot waits in its vault for a target. */
async function settled(w: FornadaWorld, source: { fornada: Address; legs: Address[] }) {
  expectOk(await send(w, [await settleIx(source.fornada, source.legs)]));
  expect(readFornada(w, source.fornada)).toMatchObject({ outcome: 2, rollover_out: ROLLOVER });
  // Its one ticket settled (paid nothing, no winner): only the rollover keeps it open.
  expectOk(await send(w, [await settleTicketIx(source.fornada, w.bakers[0].address)]));
  return readFornada(w, source.fornada).settled_at as bigint;
}

/** Three house legs whose entries close a month out, so their Fornada still sells tickets after the admin's wait. */
async function longLegs(w: FornadaWorld) {
  const legs = [];
  for (let i = 0; i < 3; i++)
    legs.push((await houseOpened(w, w.opener, { deadlineAt: now(w.client) + 30n * P.DAY })).campaign);
  return legs;
}

describe("the rollover's target", () => {
  test("refused before the source settled or with a leg recorded; the rollover waits, then rolls", async () => {
    const w = await fornadaWorld();
    const source = await losing(w, 5n);
    // Created before the source settles: the same series, still selling, and refused.
    const early = await created(w, await openLegs(w, 3), { series: 5n });
    setTime(w.client, now(w.client) + 10n);
    await settled(w, source);
    const close = (next?: Address) => closeIx(source.fornada, w.opener.address, next);
    const held = balance(w, source.vault);

    // No target yet: the rollover waits in the source's vault.
    expectError(await send(w, [await close()]), "FornadaNextRequired");
    expectError(await send(w, [await close(early.fornada)]), "FornadaNextBeforeSettle");
    // Created after it, but one leg already recorded.
    const recorded = await losing(w, 5n);
    expectOk(await send(w, [await settleIx(recorded.fornada, recorded.legs.slice(0, 1))]));
    expect(readFornada(w, recorded.fornada)).toMatchObject({ status: 0, legs_recorded: 1 });
    expectError(await send(w, [await close(recorded.fornada)]), "FornadaNextLegRecorded");
    expect(balance(w, source.vault)).toBe(held);
    expect(readFornada(w, source.fornada).rollover_out).toBe(ROLLOVER);

    // A Fornada of its series, still selling, created after it settled, nothing recorded: it takes the rollover.
    const next = await created(w, await openLegs(w, 3), { series: 5n });
    const before = balance(w, next.vault);
    const closed = expectOk(await send(w, [await close(next.fornada)]));
    expect(closed.events[0].data).toMatchObject({
      next_fornada: next.fornada,
      rollover_sent: ROLLOVER,
      by_admin: false,
    });
    expect([balance(w, next.vault) - before, readFornada(w, next.fornada).rollover_in]).toEqual([ROLLOVER, ROLLOVER]);
    expect([gone(w, source.fornada), gone(w, source.vault)]).toEqual([true, true]);
  });

  test("refused once the target's tickets are closed; the rollover still waits", async () => {
    const w = await fornadaWorld();
    const source = await losing(w, 5n);
    await settled(w, source);
    const target = await created(w, await openLegs(w, 3), { series: 5n });
    const held = balance(w, source.vault);
    setTime(w.client, readFornada(w, target.fornada).ticket_close_at as bigint);
    const sent = await send(w, [await closeIx(source.fornada, w.opener.address, target.fornada)]);
    expectError(sent, "FornadaNextTicketsClosed");
    expect([balance(w, source.vault), readFornada(w, target.fornada).rollover_in]).toEqual([held, 0n]);
  });

  test("a retired series: the admin routes the rollover to another series a week after the source settled", async () => {
    const w = await fornadaWorld();
    const source = await losing(w, 5n);
    // Of another series and created before the source settles: refused on the admin's route too.
    const early = await created(w, await longLegs(w), { series: 6n });
    setTime(w.client, now(w.client) + 10n);
    const settledAt = await settled(w, source);
    const target = await created(w, await longLegs(w), { series: 6n });
    const close = (next: Address, admin?: Parameters<typeof closeIx>[3]) =>
      closeIx(source.fornada, w.opener.address, next, admin);

    // Without the admin, the series rule holds; the admin's slot signed by anyone else is refused.
    expectError(await send(w, [await close(target.fornada)]), "FornadaSeriesMismatch");
    expectError(await send(w, [await close(target.fornada, w.opener)]), "NotAdmin");
    expectError(await send(w, [await close(target.fornada, w.admin)]), "FornadaRetireTooSoon");
    setTime(w.client, settledAt + BigInt(FORNADA.retireWaitSecs) - 1n);
    expectError(await send(w, [await close(target.fornada, w.admin)]), "FornadaRetireTooSoon");
    setTime(w.client, settledAt + BigInt(FORNADA.retireWaitSecs));
    expectError(await send(w, [await close(early.fornada, w.admin)]), "FornadaNextBeforeSettle");

    // The week over: routed, the money to the next Fornada's bakers, nothing more to Brot.
    const feeVault = await P.feeVaultPda();
    const [feeBefore, vaultBefore] = [balance(w, feeVault), balance(w, target.vault)];
    const closed = expectOk(await send(w, [await close(target.fornada, w.admin)]));
    expect(closed.events[0].data).toMatchObject({
      next_fornada: target.fornada,
      rollover_sent: ROLLOVER,
      by_admin: true,
    });
    expect(balance(w, target.vault) - vaultBefore).toBe(ROLLOVER);
    expect(readFornada(w, target.fornada)).toMatchObject({ series: 6n, rollover_in: ROLLOVER });
    expect(balance(w, feeVault)).toBe(feeBefore);
    expect([gone(w, source.fornada), gone(w, source.vault)]).toEqual([true, true]);
  });
});
