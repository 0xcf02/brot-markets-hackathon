/**
 * Purpose: a Fornada's whole cycle on the binary (V5-PROGRAM-SPEC 1.0.9 section 5.15; Sprint 30): the house opener
 *          creates one over three house campaigns (the tickets close at their earliest entry close, the stake bounds
 *          US$1 to US$100 at the SOL/USD price, the rates copied, each leg held); four tickets are bought; each leg runs
 *          its own way to final (resolved NO, the review window over, finalized) and holds its close until the Fornada
 *          records it (`FornadaLegHeld`); one settlement records the three and settles: the fee on the losing stakes and
 *          the house share to the fee vault, the winners' pool; each ticket is paid pro rata or settled for its rent;
 *          the close sends the dust to the fee vault and both rents to the opener. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";

import { buildFinalizeCampaign } from "@brot/sdk/tx";

import { openingLamports, readCampaign, SOL_CHARGED } from "./flows";
import {
  bought,
  closeIx,
  created,
  fornadaWorld,
  gone,
  openLegs,
  readFornada,
  readTicket,
  settleIx,
  settleTicketIx,
  SOL,
} from "./fornada-kit";
import { resolveNo } from "./free-openings";
import { layoutSize } from "./layouts";
import * as P from "./program";
import { balance, expectError, expectOk, rentFor, send, setTime } from "./setup";
import { FORNADA, TICKET } from "./structs-v5";

const [YES, NO] = [P.Side.Yes, P.Side.No];

describe("a Fornada's cycle", () => {
  test("created, four tickets, three legs final, settled, paid and closed", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    const closes = legs.map((leg) => readCampaign(w, leg).entries_close_at as bigint);
    const openerBefore = balance(w, w.opener.address);
    const { sent, fornada, vault, id } = await created(w, legs, { series: 7n });
    const rents = rentFor(w, layoutSize(FORNADA)) + rentFor(w, 0);
    expect(openerBefore - balance(w, w.opener.address)).toBe(rents);
    const [min, max] = [openingLamports(1n, SOL_CHARGED), openingLamports(100n, SOL_CHARGED)];
    const stored = readFornada(w, fornada);
    expect(stored).toMatchObject({
      ...{ tag: 11, version: 1, status: 0, outcome: 0, leg_count: 3, legs_recorded: 0, fee_bps: 1_000 },
      ...{ house_share_bps: 100, id, series: 7n, rent_payer: w.opener.address, stake_min_usd: 1, stake_max_usd: 100 },
      ...{ min_stake: min, max_stake: max, ticket_close_at: closes.reduce((a, b) => (a < b ? a : b)), event_seq: 1n },
    });
    for (const leg of legs) expect(readCampaign(w, leg).fornada_refs).toBe(1);
    expect(sent.events.map((e) => e.name)).toEqual(["FornadaCreated"]);
    expect(sent.events[0].data).toMatchObject({ fornada, seq: 0n, id, series: 7n, leg_count: 3 });

    // Four tickets: two on NO, NO, NO (the winners), one YES, NO, NO and one YES, YES, YES.
    const [ana, bia, caio] = w.bakers;
    // US$100 is about 0.84 SOL at the captured price: every stake below it.
    const tickets = [
      { baker: ana, index: 0, picks: [NO, NO, NO], stake: SOL / 2n },
      { baker: bia, index: 0, picks: [YES, NO, NO], stake: (8n * SOL) / 10n },
      { baker: caio, index: 0, picks: [NO, NO, NO], stake: SOL / 4n },
      { baker: ana, index: 1, picks: [YES, YES, YES], stake: SOL / 10n },
    ];
    const ticketRent = rentFor(w, layoutSize(TICKET));
    for (const t of tickets) {
      const before = [balance(w, t.baker.address), balance(w, vault)];
      const { sent: buy, ticket } = await bought(w, t.baker, fornada, legs, t);
      expect([before[0] - balance(w, t.baker.address), balance(w, vault) - before[1]]).toEqual([
        t.stake + ticketRent,
        t.stake,
      ]);
      expect(readTicket(w, ticket)).toMatchObject({ tag: 12, index: t.index, fornada, baker: t.baker.address });
      expect(buy.events[0]).toMatchObject({ name: "TicketBought", data: { fornada, stake: t.stake } });
    }
    const [stakes, winning] = [(165n * SOL) / 100n, (75n * SOL) / 100n];
    // NO, NO, NO is combination 0; YES, NO, NO is 1; YES, YES, YES is 7.
    expect(readFornada(w, fornada)).toMatchObject({ stakes_total: stakes, tickets: 4, tickets_open: 4 });
    const combos = [winning, (8n * SOL) / 10n, 0n, 0n, 0n, 0n, 0n, SOL / 10n];
    expect(readFornada(w, fornada).combo_stake.slice(0, 8)).toEqual(combos);

    // Each leg its own way to final: resolved NO, its review window over, finalized (no entry: Settled).
    for (const leg of legs) await resolveNo(w, leg);
    expectError(await send(w, [await settleIx(fornada, legs)]), "FornadaLegNotFinal");
    setTime(w.client, (readCampaign(w, legs[2]).review_ends_at as bigint) + 1n);
    for (const leg of legs) expectOk(await send(w, [await buildFinalizeCampaign({ campaign: leg })]));
    for (const leg of legs) expect(readCampaign(w, leg).status).toBe(P.Status.Settled);

    // One settlement records the three legs and settles.
    const feeVault = await P.feeVaultPda();
    const feeBefore = balance(w, feeVault);
    const settled = expectOk(await send(w, [await settleIx(fornada, legs)]));
    // 10% of the 0.9 SOL that lost, 1% of the 1.65 SOL staked.
    const [fee, share] = [(9n * SOL) / 100n, (165n * SOL) / 10_000n];
    const pool = stakes - fee - share;
    expect(balance(w, feeVault) - feeBefore).toBe(fee + share);
    expect(readFornada(w, fornada)).toMatchObject({
      ...{ status: 1, outcome: 1, legs_recorded: 7, legs_void: 0, legs_yes: 0, fee, house_share: share },
      ...{ payout_pool: pool, payout_base: winning, rollover_out: 0n },
    });
    for (const leg of legs) expect(readCampaign(w, leg).fornada_refs).toBe(0);
    expect(settled.events[0]).toMatchObject({ name: "FornadaSettled", data: { fornada, outcome: 1, fee } });

    // Each ticket: a winner pro rata to its stake, a loser its rent alone.
    const paid: bigint[] = [];
    for (const t of tickets) {
      const ticket = await P.ticketPda(fornada, t.baker.address, t.index);
      const before = balance(w, t.baker.address);
      const done = expectOk(await send(w, [await settleTicketIx(fornada, t.baker.address, t.index)]));
      const wins = t.picks.every((pick) => pick === NO);
      const payout = wins ? (t.stake * pool) / winning : 0n;
      expect(balance(w, t.baker.address) - before).toBe(payout + ticketRent);
      expect(gone(w, ticket)).toBe(true);
      expect(done.events[0]).toMatchObject({ name: "TicketSettled", data: { payout, eligible: wins } });
      paid.push(payout);
    }
    const dust = pool - paid.reduce((a, b) => a + b, 0n);
    expect(dust).toBeLessThan(2n);
    expect(readFornada(w, fornada)).toMatchObject({ tickets_open: 0, paid_out: pool - dust });

    // The close: the dust to the fee vault, both rents to the opener; both accounts gone.
    const [feeAt, openerAt] = [balance(w, feeVault), balance(w, w.opener.address)];
    const closed = expectOk(await send(w, [await closeIx(fornada, w.opener.address)]));
    expect(balance(w, feeVault) - feeAt).toBe(dust);
    expect(balance(w, w.opener.address) - openerAt).toBe(rents);
    expect([gone(w, fornada), gone(w, vault)]).toEqual([true, true]);
    expect(closed.events[0]).toMatchObject({ name: "FornadaClosed", data: { rollover_sent: 0n, dust_swept: dust } });
  });
});
