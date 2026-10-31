/**
 * Purpose: the keeper settles a USDC campaign on the program (Sprint 37, lane s37a; Sprint 29's open items 1 to 3,
 *          Sprint 29b's open item 1), on LiteSVM with Sprint 29's test mint: every step with its token tail; the
 *          `settle_entry` batches at most 6 a transaction; a missing ATA opened by the keeper's wallet only because the
 *          program would hold its payout back, which then lands in it; a frozen ATA's payout moved into its escrow and
 *          a given-away one's too, each alone in its transaction; the campaign closed; the frozen escrow released once
 *          its ATA is thawed, the given-away one left waiting; and the USDC sweep once the fee recipient's ATA exists.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { readCampaign, readConfig } from "../../../tests/brot/flows";
import { resolveNo } from "../../../tests/brot/free-openings";
import { escrowPda, giveAway } from "../../../tests/brot/escrow-kit";
import * as P from "../../../tests/brot/program";
import { balance, expectOk, fundedWallet, setTime } from "../../../tests/brot/setup";
import { joinUsdc, openUsdc, USD, usdcBaker, fundUsdc } from "../../../tests/brot/usdc-support";
import {
  ataOf,
  closeTokenAccount,
  feeVaultTokenPda,
  setTokenState,
  TOKEN_RENT,
  tokenBalance,
} from "../../../tests/brot/usdc-kit";
import { runCycle } from "../src/cycle";
import { landedEvents, usdcContext, usdcKeeperWorld } from "./kit/usdc-world";

const STAKE = 100n * USD;

describe("the keeper settles a USDC campaign", () => {
  test("token tails, batches of 6, a missing ATA opened, frozen and given-away payouts escrowed alone, released on thaw", async () => {
    const w = await usdcKeeperWorld();
    const opened = await openUsdc(w);
    expectOk(opened.sent);
    const { campaign } = opened;
    const winners = [];
    for (let i = 0; i < 8; i++) winners.push(await usdcBaker(w));
    const [missing, frozen, given] = [await usdcBaker(w), await usdcBaker(w), await usdcBaker(w)];
    for (const baker of [...winners, missing, frozen, given])
      expectOk(await joinUsdc(w, baker, campaign, P.Side.No, STAKE));
    expectOk(await joinUsdc(w, w.baker, campaign, P.Side.Yes, 300n * USD));
    const ata = async (who: { address: Address }) => ataOf(who.address, w.mint);
    closeTokenAccount(w, await ata(missing));
    setTokenState(w, await ata(frozen), 2);
    setTokenState(w, await ata(w.baker), 2); // the loser: frozen, owed nothing, so no escrow slot is expected
    giveAway(w, await ata(given), (await fundedWallet(w)).address);
    await resolveNo(w, campaign);

    const logs: Array<[string, Record<string, unknown>]> = [];
    const ctx = usdcContext(w, (event, fields) => void logs.push([event, fields]));
    const before = {
      usable: tokenBalance(w, await ata(winners[0]!)),
      keeper: w.client.svm.getBalance(w.keeper.address)!,
    };
    expect((await runCycle(ctx, false)).settle).toMatchObject({ refused: 0, failed: 0 }); // the tallies
    setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
    const from = w.sent.length;
    for (let i = 0; i < 3 && w.client.svm.getAccount(campaign).exists; i++) await runCycle(ctx, false);
    expect(w.client.svm.getAccount(campaign).exists).toBe(false); // finalized, paid and closed
    // The frozen loser, owed nothing: its escrow slots refused (`TokenTailNotExpected`), then settled without them.
    const loserStep = `settleEntry:${campaign}:${w.baker.address}`;
    const refused = logs.filter(([e]) => e === "settle-refused");
    expect(refused.map(([, f]) => [f.step, f.detail])).toEqual([[loserStep, "TokenTailNotExpected"]]);
    expect(logs.some(([e, f]) => e === "settle-landed" && f.step === loserStep)).toBe(true);
    expect(w.client.svm.getAccount(await escrowPda(campaign, w.baker.address, w.mint)).exists).toBe(false);

    const paid = tokenBalance(w, await ata(winners[0]!)) - before.usable;
    expect(paid > STAKE).toBe(true);
    for (const winner of winners) expect(tokenBalance(w, await ata(winner))).toBe(before.usable + paid);
    // The missing ATA was opened by the keeper's wallet (its rent), and the payout landed in it.
    expect(tokenBalance(w, await ata(missing))).toBe(paid);
    expect(balance(w, await ata(missing))).toBe(TOKEN_RENT);
    expect(logs.some(([e, f]) => e === "settle-landed" && String(f.step).startsWith("ataCreate:"))).toBe(true);
    expect(before.keeper - w.client.svm.getBalance(w.keeper.address)! >= TOKEN_RENT).toBe(true);
    // The frozen and the given-away payouts moved into their escrows; their ATAs got nothing.
    const [frozenEscrow, givenEscrow] = [
      await escrowPda(campaign, frozen.address, w.mint),
      await escrowPda(campaign, given.address, w.mint),
    ];
    expect([tokenBalance(w, frozenEscrow), tokenBalance(w, givenEscrow)]).toEqual([paid, paid]);
    // At most 6 `settle_entry` a transaction, and each escrow move alone in its own.
    const perTx = (await landedEvents(w, from)).map((events) => events.filter((e) => e.name === "EntrySettled"));
    expect(Math.max(...perTx.map((list) => list.length))).toBe(6);
    for (const who of [frozen, given]) {
      const tx = perTx.find((list) => list.some((e) => e.name === "EntrySettled" && e.data.baker === who.address));
      expect(tx?.length).toBe(1);
    }

    // The thaw: the frozen escrow is released to its ATA; the given-away one waits for its owner.
    setTokenState(w, await ata(frozen), 1);
    await runCycle(ctx, false);
    expect(w.client.svm.getAccount(frozenEscrow).exists).toBe(false);
    expect(tokenBalance(w, await ata(frozen))).toBe(10_000n * USD - STAKE + paid);
    expect(logs.some(([e]) => e === "escrow-release")).toBe(true);
    expect(tokenBalance(w, givenEscrow)).toBe(paid);

    // The USDC sweep waits for the fee recipient's ATA, then moves every unit to it.
    const feeRecipient = (await readConfig(w)).fee_recipient as Address;
    const feeToken = await feeVaultTokenPda(w.mint);
    const held = tokenBalance(w, feeToken);
    expect(held > 0n).toBe(true);
    expect(logs.some(([e]) => e === "sweep-usdc-waits")).toBe(true);
    await fundUsdc(w, feeRecipient, 0n);
    await runCycle(ctx, false);
    expect([tokenBalance(w, await ataOf(feeRecipient, w.mint)), tokenBalance(w, feeToken)]).toEqual([held, 0n]);
    expect(logs.some(([e]) => e === "token-fees-swept")).toBe(true);
  });
});
