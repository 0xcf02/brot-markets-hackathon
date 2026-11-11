/**
 * Purpose: Sprint 30's review round on the binary, the creation and the buy (V5-PROGRAM-SPEC 1.0.9 section 5.15,
 *          [FD 2026-10-29]): a leg a Fornada holds is cancelled by nobody, its creator holding tickets, the house
 *          opener or a team key (`FornadaLegHeld`), while a campaign no Fornada holds still is; the config's Fornada
 *          limits, zero or out of order, refuse a creation (`LimitOutOfRange`); a leg whose outcome is knowable refuses
 *          it (the join lock, `OutcomeKnowable`); a buy's retry keeps the index saved before its first send, as A-9
 *          keeps a join's `expectedEntryTotal`, so it is refused (`AlreadyInitialized`) and nothing moves. Runs after
 *          the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada), the review round
 */
import { describe, expect, test } from "bun:test";

import { ticketIndexForBuy } from "@brot/sdk/tx";

import { BTC_PRICE, readCampaign } from "./flows";
import { bought, created, fornadaWorld, gone, openLegs, readFornada, SOL, tryBuy, tryCreate } from "./fornada-kit";
import { decode, encode } from "./layouts";
import { tryOpen } from "./opening";
import * as P from "./program";
import { cancelCampaignIx } from "./question";
import { accountData, balance, expectError, expectOk, now, send, setPriceAccount, type World } from "./setup";
import { GLOBAL_CONFIG } from "./structs";

const [YES, NO] = [P.Side.Yes, P.Side.No];

/** The captured BTC/USD account at its sponsored address at `price`, published 5 s ago. */
const btcAt = (w: World, price: bigint) =>
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { price, publishTime: now(w.client) - 5n });

/** Writes the config's Fornada limits straight into LiteSVM, past `admin_set_limits`' own checks. */
async function writeFornadaLimits(w: World, limits: Record<string, unknown>) {
  const at = await P.configPda();
  const account = w.client.svm.getAccount(at);
  if (!account.exists) throw new Error("no config");
  const values = decode(GLOBAL_CONFIG, accountData(w, at));
  const fornada = { ...(values.fornada as Record<string, unknown>), ...limits };
  w.client.svm.setAccount({ ...account, address: at, data: encode(GLOBAL_CONFIG, { ...values, fornada }) });
}

describe("the review round: creation and buy", () => {
  test("a held leg is cancelled by nobody: its creator holding tickets, the house opener, a team key", async () => {
    const w = await fornadaWorld();
    const mine = await tryOpen(w, w.creator);
    expectOk(mine.sent);
    const house = await openLegs(w, 2);
    const legs = [mine.campaign, ...house];
    const { fornada } = await created(w, legs);
    expect(legs.map((leg) => readCampaign(w, leg).fornada_refs)).toEqual([1, 1, 1]);
    // The user-opened leg's creator holds a ticket on it, and tries to cancel it.
    await bought(w, w.creator, fornada, legs, { picks: [YES, YES, NO], stake: SOL / 10n });
    expectError(await send(w, [await cancelCampaignIx(w.creator, mine.campaign)]), "FornadaLegHeld");
    // The house path: neither the house opener nor a team key cancels a held house leg.
    for (const who of [w.opener, w.team]) {
      expectError(await send(w, [await cancelCampaignIx(who, house[0])]), "FornadaLegHeld");
    }
    for (const leg of legs) expect(readCampaign(w, leg).status).toBe(P.Status.Open);
    // A campaign no Fornada holds is cancelled as before.
    const [free] = await openLegs(w, 1);
    expectOk(await send(w, [await cancelCampaignIx(w.opener, free)]));
    expect(readCampaign(w, free).status).toBe(P.Status.Settled);
  });

  test("the config's Fornada limits, zero or out of order, refuse a creation; nothing is created", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    const kept = decode(GLOBAL_CONFIG, accountData(w, await P.configPda())).fornada as Record<string, unknown>;
    for (const bad of [
      { stake_min_usd: 0, stake_max_usd: 0 },
      { stake_min_usd: 50, stake_max_usd: 10 },
    ]) {
      await writeFornadaLimits(w, bad);
      const refused = await tryCreate(w, w.opener, legs);
      expectError(refused.sent, "LimitOutOfRange");
      expect(gone(w, refused.fornada)).toBe(true);
    }
    await writeFornadaLimits(w, kept);
    expectOk((await tryCreate(w, w.opener, legs)).sent);
  });

  test("a leg whose outcome is knowable refuses a creation (the join lock); nothing is created", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    btcAt(w, readCampaign(w, legs[1]).target as bigint);
    const refused = await tryCreate(w, w.opener, legs);
    expectError(refused.sent, "OutcomeKnowable");
    expect(gone(w, refused.fornada)).toBe(true);
    expect(legs.map((leg) => readCampaign(w, leg).fornada_refs)).toEqual([0, 0, 0]);
    btcAt(w, BTC_PRICE);
    expectOk((await tryCreate(w, w.opener, legs)).sent);
  });

  test("a buy's retry keeps its saved index: refused, nothing moves (as A-9 keeps expectedEntryTotal)", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    const { fornada, vault } = await created(w, legs);
    const [ana] = w.bakers;
    expect([ticketIndexForBuy({ used: [] }), ticketIndexForBuy({ used: [0, 1, 3] })]).toEqual([0, 2]);
    // The index is chosen once and saved before the first send; the retry passes it back.
    const saved = ticketIndexForBuy({ used: [] });
    const ticket = { index: saved, picks: [YES, NO, YES], stake: SOL / 10n };
    await bought(w, ana, fornada, legs, ticket);
    const before = [balance(w, ana.address), balance(w, vault)];
    const index = ticketIndexForBuy({ saved, used: [saved] });
    expect(index).toBe(saved);
    expectError((await tryBuy(w, ana, fornada, legs, { ...ticket, index })).sent, "AlreadyInitialized");
    expect([balance(w, ana.address), balance(w, vault)]).toEqual(before);
    expect(readFornada(w, fornada)).toMatchObject({ tickets: 1, stakes_total: SOL / 10n });
  });
});
