/**
 * Purpose: two more of section 5.7's edge cases on the binary (V5-PROGRAM-SPEC 1.0.5; Sprint 28's review): a pot that
 *          settles OneSided because its split fails the viability rule, with on-time Turbo on BOTH sides, where every
 *          Turbo comes back whole, with no Turbo fee and nothing shared pro rata; and a Refund of a house campaign
 *          (an automatic void its team records as the house's failure), with Turbo on both sides, where every Turbo
 *          comes back whole too. Each payout equals the SDK's mirror and each campaign closes on its books (I1′, I6′).
 *          A house campaign cannot be cancelled once it has an entry (`CancelAfterEntry`), so its Refund with entries
 *          is the team's void. Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  28 (the Turbo pool), the review's round 1
 */
import { describe, expect, test } from "bun:test";

import { SettleMode } from "@brot/sdk/read";
import { buildTallyLateJoins, buildTeamVoidCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import { houseOpened, resolveNo } from "./free-openings";
import * as P from "./program";
import { expectOk, fundedWallet, send } from "./setup";
import { closesWithTurbo, settledTurbo, surcharge, turboJoin } from "./turbo-support";
import { opened, resolveVoid, tallyAndFinalize, voucherWorld } from "./vouchers";

const SOL = P.SOL;

describe("the Turbo when the pot does not split (section 5.7)", () => {
  test("OneSided by the viability rule, Turbo on both sides: every Turbo back whole, no fee, nothing pro rata", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const [winner, loser] = [w.baker, await fundedWallet(w)];
    // NO wins with 20 SOL; YES holds 0.1 SOL, less than Brot's fee and the creator's 1% of 20.1 SOL: no split.
    expectOk(await turboJoin(w, winner, campaign, P.Side.No, 20n * SOL));
    expectOk(await turboJoin(w, loser, campaign, P.Side.Yes, SOL / 10n));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [winner.address, loser.address]);
    const c = readCampaign(w, campaign);
    expect(c).toMatchObject({ settle_mode: SettleMode.OneSided, pool_yes: SOL / 10n, pool_no: 20n * SOL });
    expect(c).toMatchObject({ turbo_fee: 0n, turbo_distributable: 0n });
    expect([c.turbo_no, c.turbo_yes]).toEqual([surcharge(20n * SOL), surcharge(SOL / 10n)]);
    // The winner gets its own Turbo, not the loser's; the loser gets its own back, not 80% of it.
    expect(await settledTurbo(w, campaign, winner.address)).toBe(surcharge(20n * SOL));
    expect(await settledTurbo(w, campaign, loser.address)).toBe(surcharge(SOL / 10n));
    expect(await closesWithTurbo(w, campaign)).toBe(0n);
  });

  test("a house campaign's Refund (the team's void), Turbo on both sides: every Turbo back whole, the books close", async () => {
    const w = await voucherWorld();
    const { campaign } = await houseOpened(w, w.opener);
    const [a, b] = [w.baker, await fundedWallet(w)];
    expectOk(await turboJoin(w, a, campaign, P.Side.Yes, 2n * SOL));
    expectOk(await turboJoin(w, b, campaign, P.Side.No, 3n * SOL));
    await resolveVoid(w, campaign);
    for (const baker of [a, b])
      expectOk(await send(w, [await buildTallyLateJoins({ campaign, baker: baker.address, from: 0, to: 1 })]));
    const reason = P.VoidReason.TeamHouseFailure;
    const noteHash = new Uint8Array(32);
    expectOk(await send(w, [await buildTeamVoidCampaign({ teamMember: w.team, campaign, reason, noteHash })]));
    expect(readCampaign(w, campaign)).toMatchObject({ settle_mode: SettleMode.Refund, turbo_fee: 0n });
    expect(await settledTurbo(w, campaign, a.address)).toBe(surcharge(2n * SOL));
    expect(await settledTurbo(w, campaign, b.address)).toBe(surcharge(3n * SOL));
    expect(await closesWithTurbo(w, campaign, w.opener.address)).toBe(0n);
  });
});
