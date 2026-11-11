/**
 * Purpose: `creator_cancel_campaign` on the binary (V5-PROGRAM-SPEC section 5.10, I7′, I19): the stored creator
 *          cancels its open campaign before the first entry; it goes to `Settled` through the Refund snapshot as a
 *          `CreatorCancelled` void, `CampaignCancelled` names the origin and the valve slot released; then
 *          `settle_prize` returns the prize, `collect_fee` keeps the opening fee for Brot, `close_campaign` closes the
 *          question marker, and the same question opens again. A house campaign is cancelled by the house opener or a
 *          team key and held no valve slot; a credit campaign burns its credit and releases its slot (Sprint 25). Its
 *          refusals: `NotCreator` (a stranger, a team key), `NotHouseOpener` (anyone else on a house campaign),
 *          `CancelAfterEntry` (after a join, after resolution, a second time), an unsigned creator; the pause never
 *          stops it. The host tests are programs/brot-markets/tests/cancel_rules.rs. Runs after the SBF build.
 * Version: 0.0.2 (Sprint 25: the house cancel, the credit burned)
 * Sprint:  24 (core rules); 25
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, type Address } from "@solana/kit";

import { join, readCampaign, readConfig } from "./flows";
import { creditOpened, grant, houseOpened, readCredits, rolesWorld } from "./free-openings";
import * as I from "./instructions";
import * as S from "./instructions-settlement";
import { openingWorld, rents, tryOpen, type OpeningWorld } from "./opening";
import * as P from "./program";
import { cancelCampaignIx, storedQuestion } from "./question";
import { balance, expectError, expectOk, fundedWallet, send, setPriceAccount, setTime } from "./setup";

/** `SettleMode::Refund` (state/enums.rs). */
const REFUND = 3;

/** A campaign `who` opened (the Loaf by default), still taking entries. */
async function opened(w: OpeningWorld, who = w.creator, over = {}) {
  const sent = await tryOpen(w, who, over);
  expectOk(sent.sent);
  return sent;
}

const cancelled = (events: { name: string; data: Record<string, unknown> }[]) =>
  events.find((e) => e.name === "CampaignCancelled")?.data;

describe("the creator cancels before the first entry", () => {
  test("a paid campaign: a settled Refund, the valve slot released, the prize back, the fee kept, the marker closed", async () => {
    const w = await openingWorld();
    const { args, campaign, vault } = await opened(w);
    expect((await readConfig(w)).open_campaigns).toBe(1);
    const stored = readCampaign(w, campaign);
    const [prize, fee] = [stored.prize_lamports as bigint, stored.opening_fee_lamports as bigint];

    const ok = expectOk(await send(w, [await cancelCampaignIx(w.creator, campaign)]));
    expect(cancelled(ok.events)).toMatchObject({ campaign, seq: 1n, signer: w.creator.address, origin: P.Origin.Paid });
    expect(cancelled(ok.events)).toMatchObject({ credit_burned: false, valve_released: true });
    expect(readCampaign(w, campaign)).toMatchObject({
      ...{
        status: P.Status.Settled,
        outcome: P.Outcome.Void,
        void_reason: P.VoidReason.CreatorCancelled,
        settle_mode: REFUND,
      },
      ...{ creator_share: 0n, creator_share_settled: true, event_seq: 2n },
    });
    expect((await readConfig(w)).open_campaigns).toBe(0);

    // The prize back to the creator, the opening fee to Brot (an outside cause, P-4), then the close.
    const before = balance(w, w.creator.address);
    expectOk(await send(w, [S.settlePrizeIx(campaign, vault, w.creator.address)]));
    expect(balance(w, w.creator.address) - before).toBe(prize);
    const feeVault = await P.feeVaultPda();
    const fees = balance(w, feeVault);
    expectOk(await send(w, [S.collectFeeIx(campaign, vault, feeVault)]));
    expect(balance(w, feeVault) - fees).toBe(fee);
    const question = storedQuestion(w, campaign);
    const closing = balance(w, w.creator.address);
    expectOk(await send(w, [S.closeCampaignIx(campaign, vault, w.creator.address, feeVault, question)]));
    const rent = rents(w);
    expect(balance(w, w.creator.address) - closing).toBe(rent.campaign + rent.vault + rent.question);
    expect([balance(w, campaign), balance(w, vault), balance(w, question)]).toEqual([0n, 0n, 0n]);

    // I19: the marker is gone, so the same question opens again while its deadline is ahead.
    const again = await tryOpen(w, w.creator, { target: args.target, deadlineAt: args.deadlineAt });
    expectOk(again.sent);
    expect(storedQuestion(w, again.campaign)).toBe(question);
  });

  test("a house campaign: the house opener or a team key cancels it, whoever opened it; no valve slot", async () => {
    const w = await rolesWorld();
    // Sprint 25 (section 5.10, [G0]): the house's campaign is the house's, so either role cancels the other's opening.
    for (const [opener, canceller] of [
      [w.opener, w.team],
      [w.team, w.opener],
    ] as const) {
      const { campaign } = await houseOpened(w, opener);
      const ok = expectOk(await send(w, [await cancelCampaignIx(canceller, campaign)]));
      const event = { origin: P.Origin.House, valve_released: false, credit_burned: false };
      expect(cancelled(ok.events)).toMatchObject({ ...event, signer: canceller.address });
      expect(readCampaign(w, campaign)).toMatchObject({ status: P.Status.Settled, settle_mode: REFUND });
    }
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("a credit campaign: its credit is burned, nothing restored, and its valve slot released (I7′)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 2, batch: 0 }));
    const { campaign } = await creditOpened(w, w.kol);
    expect((await readConfig(w)).open_campaigns).toBe(1);
    const ok = expectOk(await send(w, [await cancelCampaignIx(w.kol, campaign)]));
    const event = { origin: P.Origin.Credit, valve_released: true, credit_burned: true };
    expect(cancelled(ok.events)).toMatchObject(event);
    expect((await readConfig(w)).open_campaigns).toBe(0);
    // Section 5.2: a cancel burns the credit; the record keeps the one left.
    expect((await readCredits(w, w.kol.address))?.loaf).toBe(1);
  });

  test("the pause stops no cancel: it takes no money in", async () => {
    const w = await openingWorld();
    const { campaign } = await opened(w);
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectOk(await send(w, [await cancelCampaignIx(w.creator, campaign)]));
  });
});

describe("the cancel refuses", () => {
  test("anyone but the stored creator, a team key and the admin included (NotCreator)", async () => {
    const w = await openingWorld();
    const { campaign } = await opened(w);
    const stranger = await fundedWallet(w);
    for (const who of [stranger, w.team, w.admin]) {
      expectError(await send(w, [await cancelCampaignIx(who, campaign)]), "NotCreator");
    }
    expect(readCampaign(w, campaign).status).toBe(P.Status.Open);
  });

  test("a house campaign's cancel by anyone but the house opener or a team key (NotHouseOpener)", async () => {
    const w = await rolesWorld();
    const { campaign } = await houseOpened(w, w.opener);
    const stranger = await fundedWallet(w);
    for (const who of [stranger, w.admin, w.creator, w.authority]) {
      expectError(await send(w, [await cancelCampaignIx(who, campaign)]), "NotHouseOpener");
    }
    expect(readCampaign(w, campaign).status).toBe(P.Status.Open);
  });

  test("an unsigned creator", async () => {
    const w = await openingWorld();
    const { campaign } = await opened(w);
    const ix = await cancelCampaignIx(w.creator, campaign);
    const unsigned = I.withSlot(ix, 0, { role: AccountRole.READONLY });
    expectError(await send(w, [unsigned]), "MissingSignature");
  });

  test("after the first entry, after resolution, and a second time (CancelAfterEntry)", async () => {
    const w = await openingWorld();
    const joined = await opened(w);
    const baker = await fundedWallet(w);
    expectOk(await join(w, baker, joined.campaign, { side: P.Side.Yes, amount: P.SOL }));
    expectError(await send(w, [await cancelCampaignIx(w.creator, joined.campaign)]), "CancelAfterEntry");

    const twice = await opened(w);
    expectOk(await send(w, [await cancelCampaignIx(w.creator, twice.campaign)]));
    expectError(await send(w, [await cancelCampaignIx(w.creator, twice.campaign)]), "CancelAfterEntry");
    expect((await readConfig(w)).open_campaigns).toBe(1);

    // Resolved (a NO after the deadline, the sponsored feed fresh): no longer Open.
    const resolved = await opened(w);
    const deadline = readCampaign(w, resolved.campaign).deadline_at as bigint;
    setTime(w.client, deadline + 120n);
    const metric = readCampaign(w, resolved.campaign).metric_account as Address;
    const postedSlot = w.client.svm.getClock().slot - 2n;
    setPriceAccount(w.client, metric, "pyth-btc-usd-devnet", { conf: 0n, publishTime: deadline - 10n, postedSlot });
    expectOk(await send(w, [I.resolveCampaignIx(resolved.campaign, metric)]));
    expectError(await send(w, [await cancelCampaignIx(w.creator, resolved.campaign)]), "CancelAfterEntry");
  });
});
