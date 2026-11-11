/**
 * Purpose: `settle_sponsor_prize` and the books on the binary (V5-PROGRAM-SPEC 1.0.5 sections 5.5, 5.10 and 8; Sprint
 *          26): in a Split the pot parts reach the winners through D and no lamport of the vault goes back; outside a
 *          Split the pot part comes back whole; on a void but a creator's cancel Brot's part comes back with it; Brot's
 *          parts no void returned reach the fee vault once, at close, with the dust (I1′, I3′, I5′, I6′, I17). Every
 *          campaign closes on its books. Two wallets: no one settles, redirects or refunds another's prize; a prize
 *          settles once, after finalize; close waits for every prize. The helpers are in
 *          sponsor-settle-support.ts. Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { decodeCampaign, SettleMode, snapshotOf, VoidReason } from "@brot/sdk/read";
import {
  buildCloseCampaign,
  buildCreatorCancelCampaign,
  buildTallyLateJoins,
  buildTeamVoidCampaign,
} from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import { resolveNo } from "./free-openings";
import * as I from "./instructions";
import * as I26 from "./instructions-26";
import { refreshBase, refreshSol } from "./invariant-harness";
import * as P from "./program";
import { addPrize, prizeParts, prizeWorld, settlePrize } from "./prizes";
import { accountData, expectError, expectOk, fundedWallet, send } from "./setup";
import { closed, settleCampaign, settled, settleEntries, sponsored } from "./sponsor-settle-support";
import { opened, resolveVoid, tallyAndFinalize } from "./vouchers";

const SOL = P.SOL;

describe("an added prize through settlement", () => {
  test("a Split: the pot parts join the winners' D; Brot's parts reach the fee vault at close, with the dust", async () => {
    const w = await prizeWorld();
    const { campaign, pot, brot } = await sponsored(w);
    const yes = await fundedWallet(w);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.No, amount: 3n * SOL }));
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: 2n * SOL }));
    await resolveNo(w, campaign);
    // The snapshot finalize will take, from the stored account: the same pot without the added prizes, plus them.
    const c = decodeCampaign({ owner: P.PROGRAM_ID, data: accountData(w, campaign) });
    const without = snapshotOf({ ...c, sponsorPrizeLamports: 0n }, { kind: "No" }).distributable;
    await tallyAndFinalize(w, campaign, [w.baker.address, yes.address]);
    const stored = readCampaign(w, campaign);
    expect([stored.settle_mode, stored.distributable]).toEqual([SettleMode.Split, without + pot]);
    const won = await settleEntries(w, campaign, [w.baker.address, yes.address]);
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(0n);
    expect(await settled(w, campaign, w.second)).toBe(0n);
    const swept = await closed(w, campaign);
    const dust = (stored.distributable as bigint) - won;
    // The one winner takes D whole (no rounding): the sweep is exactly Brot's held parts.
    expect([dust, swept]).toEqual([0n, brot]);
  });

  test("OneSided: each pot part comes back whole; Brot keeps its parts, moved at close", async () => {
    const w = await prizeWorld();
    const { campaign, a, b, brot } = await sponsored(w);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.Yes, amount: SOL }));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address]);
    expect(readCampaign(w, campaign).settle_mode).toBe(SettleMode.OneSided);
    await settleEntries(w, campaign, [w.baker.address]);
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(a.pot);
    expect(await settled(w, campaign, w.second)).toBe(b.pot);
    expect(await closed(w, campaign)).toBe(brot);
  });

  test("an automatic void (a stale feed) returns each sponsor's whole payment; nothing of it reaches the fee vault", async () => {
    const w = await prizeWorld();
    const { campaign, a, b } = await sponsored(w);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.Yes, amount: SOL }));
    await resolveVoid(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address]);
    expect(readCampaign(w, campaign)).toMatchObject({
      settle_mode: SettleMode.Refund,
      void_reason: VoidReason.StaleFeed,
    });
    await settleEntries(w, campaign, [w.baker.address]);
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(a.pot + a.brot);
    expect(await settled(w, campaign, w.second)).toBe(b.pot + b.brot);
    expect(await closed(w, campaign)).toBe(0n);
  });

  test("a void the team records as an outside cause returns Brot's part too; a creator's cancel keeps it", async () => {
    const w = await prizeWorld();
    const { campaign, a, b } = await sponsored(w);
    expectOk(await join(w, w.baker, campaign, { side: P.Side.No, amount: SOL }));
    // An automatic void, whose cause the team then records (a team key voids only an automatic void).
    await resolveVoid(w, campaign);
    const tally = await buildTallyLateJoins({ campaign, baker: w.baker.address, from: 0, to: 1 });
    expectOk(await send(w, [tally]));
    const reason = VoidReason.TeamOutsideCause;
    const voided = await buildTeamVoidCampaign({ teamMember: w.team, campaign, reason, noteHash: new Uint8Array(32) });
    expectOk(await send(w, [voided]));
    expect(readCampaign(w, campaign).void_reason).toBe(VoidReason.TeamOutsideCause);
    await settleEntries(w, campaign, [w.baker.address]);
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(a.pot + a.brot);
    expect(await settled(w, campaign, w.second)).toBe(b.pot + b.brot);
    expect(await closed(w, campaign)).toBe(0n);

    // The creator cancels a campaign a sponsor already added to: the pot part back, Brot's part kept (spec 5.10).
    refreshSol(w);
    refreshBase(w);
    const later = await opened(w);
    const parts = prizeParts(w, later.campaign, 500n);
    expectOk(await addPrize(w, w.sponsor, later.campaign, 500n));
    const cancel = await buildCreatorCancelCampaign({ canceller: w.creator, campaign: later.campaign });
    expectOk(await send(w, [cancel]));
    await settleCampaign(w, later.campaign);
    expect(await settled(w, later.campaign, w.sponsor)).toBe(parts.pot);
    expect(await closed(w, later.campaign)).toBe(parts.brot);
  });

  test("a pot with no entry, resolved NO: the pot part back, Brot's part kept (not a void)", async () => {
    const w = await prizeWorld();
    const { campaign, a, b, brot } = await sponsored(w);
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, []);
    expect(readCampaign(w, campaign)).toMatchObject({ settle_mode: SettleMode.Refund, void_reason: VoidReason.None });
    await settleCampaign(w, campaign);
    expect(await settled(w, campaign, w.sponsor)).toBe(a.pot);
    expect(await settled(w, campaign, w.second)).toBe(b.pot);
    expect(await closed(w, campaign)).toBe(brot);
  });

  test("two wallets: nobody settles another's prize to itself, early, twice, or closes past an open prize", async () => {
    const w = await prizeWorld();
    const { campaign } = await sponsored(w);
    const other = await opened(w);
    expectOk(await addPrize(w, w.sponsor, other.campaign, 500n));
    // Before finalize.
    expectError(await settlePrize(w, campaign, w.sponsor.address), "NotFinalized");
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, []);
    // The sponsor's prize with another wallet in the sponsor slot: the stored sponsor is not that wallet.
    const thief = await fundedWallet(w);
    const redirected = I.withSlot(await I26.settleSponsorPrizeIx(campaign, w.sponsor.address), 3, {
      address: thief.address,
    });
    expectError(await send(w, [redirected]), "PrizeSponsorMismatch");
    // Another campaign's prize in this campaign's settlement.
    const elsewhere = I.withSlot(await I26.settleSponsorPrizeIx(campaign, w.sponsor.address), 0, {
      address: await P.prizeSponsorPda(other.campaign, w.sponsor.address),
    });
    expectError(await send(w, [elsewhere]), "PrizeSponsorMismatch");
    // Close waits for both prizes.
    await settleCampaign(w, campaign);
    const question = readCampaign(w, campaign).question as Address;
    const close = await buildCloseCampaign({ campaign, rentPayer: w.creator.address, question });
    expectError(await send(w, [close]), "SponsorPrizesOpen");
    // Any wallet settles a prize, always to its own sponsor; a second settlement finds it closed.
    await settled(w, campaign, w.sponsor);
    expectError(await settlePrize(w, campaign, w.sponsor.address), "AlreadySettled");
    expectError(await send(w, [close]), "SponsorPrizesOpen");
    await settled(w, campaign, w.second);
    await closed(w, campaign);
  });
});
