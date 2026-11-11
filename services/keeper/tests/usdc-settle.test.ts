/**
 * Purpose: the keeper settles a USDC campaign on the program (Sprint 37, lane s37a; Sprint 29's open items 1 to 3,
 *          Sprint 29b's open item 1), on LiteSVM with Sprint 29's test mint: every step with its token tail; the
 *          `settle_entry` batches at most 6 a transaction; a missing ATA never opened by the keeper: its payout held, not
 *          sent as a reserve, until its owner opens it, then paid and the campaign closed; a frozen ATA's payout moved into its escrow and
 *          a given-away one's too, each alone in its transaction; the campaign closed; the frozen escrow released once
 *          its ATA is thawed, the given-away one left waiting; and the USDC sweep once the fee recipient's ATA exists.
 *          The held payout raises `payout_held` (red team RT-2, 2026-11-11).
 * Version: 0.2.1 (`payout_held`; 0.2.0, Sprint 37's fix round: the keeper never opens an ATA)
 * Sprint:  37 (lane s37a). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { readCampaign, readConfig } from "../../../tests/brot/flows";
import { resolveNo } from "../../../tests/brot/free-openings";
import { escrowPda, giveAway } from "../../../tests/brot/escrow-kit";
import * as P from "../../../tests/brot/program";
import { expectOk, fundedWallet, setTime } from "../../../tests/brot/setup";
import { joinUsdc, openUsdc, USD, usdcBaker, fundUsdc } from "../../../tests/brot/usdc-support";
import {
  ataOf,
  closeTokenAccount,
  feeVaultTokenPda,
  setTokenState,
  TOKEN_RENT,
  tokenBalance,
} from "../../../tests/brot/usdc-kit";
import { createAlerter } from "../src/alert";
import { runCycle } from "../src/cycle";
import { landedEvents, usdcContext, usdcKeeperWorld } from "./kit/usdc-world";

const STAKE = 100n * USD;

describe("the keeper settles a USDC campaign", () => {
  test("token tails, batches of 6, a missing ATA held until opened, frozen and given-away payouts escrowed alone", async () => {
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
    // RT-2: a held payout raises `payout_held`, spaced by the alerter's window while it waits.
    const alerts: Array<{ kind: string; key: string; step?: string; recipients?: number }> = [];
    ctx.settle.alerter = createAlerter({ emit: (line) => void alerts.push(JSON.parse(line)), dedupeMs: 60 * 60_000 });
    const before = {
      usable: tokenBalance(w, await ata(winners[0]!)),
      keeper: w.client.svm.getBalance(w.keeper.address)!,
    };
    expect((await runCycle(ctx, false)).settle).toMatchObject({ refused: 0, failed: 0 }); // the tallies
    setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
    const from = w.sent.length;
    for (let i = 0; i < 3; i++) await runCycle(ctx, false);
    // The missing ATA: never opened by the keeper; its payout held (one simulation, then only the ATA re-read each
    // cycle), never sent as a reserve, so the campaign waits for it.
    const missingStep = `settleEntry:${campaign}:${missing.address}`;
    expect(logs.filter(([e, f]) => e === "payout-held" && f.step === missingStep).length).toBe(1);
    const heldAlerts = alerts.filter((a) => a.kind === "payout_held");
    // One line per campaign while it waits (the review's L-4), the step in the detail.
    expect(heldAlerts).toEqual([expect.objectContaining({ key: campaign, step: missingStep, recipients: 1 })]);
    expect(w.client.svm.getAccount(await ata(missing)).exists).toBe(false);
    expect(before.keeper - w.client.svm.getBalance(w.keeper.address)! < TOKEN_RENT).toBe(true);
    expect((await landedEvents(w, from)).flat().some((e) => e.name === "PayoutReserved")).toBe(false);
    expect(readCampaign(w, campaign).entries_open).toBe(1);
    // The recipient opens its ATA: the next cycle pays it, and the campaign closes.
    await fundUsdc(w, missing.address, 0n);
    for (let i = 0; i < 2 && w.client.svm.getAccount(campaign).exists; i++) await runCycle(ctx, false);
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
    // The payout landed in the ATA its owner opened.
    expect(tokenBalance(w, await ata(missing))).toBe(paid);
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
