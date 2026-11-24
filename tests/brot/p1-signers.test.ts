/**
 * Purpose: P-1 through the binary on a campaign opened with the switch at 1, against the same at 0 (QUESTION-FORMATS-SPEC
 *          1.0.2 section 7.10; Sprint 45's fix round, red team L-5, coordinator L-3 and L-6, audit L-3): the two signer
 *          paths that can name a reason, a team void and the admin's contest decision, each naming `StaleFeed`, refund
 *          Brot's opening fee at 1 and keep it at 0; a relabel to `TeamOutsideCause`, by the team in review or by the
 *          admin at stage 2, is refused at 1 (`HouseFailureRelabel`, Sprint 47) and keeps it at 0; and a Split and a
 *          OneSided pot pay exactly the same at 0 and at 1. Kind 0, BTC/USD, in SOL; USDC: `p1-usdc.test.ts`; kind 19:
 *          `questions-cake-relabel.test.ts`. Needs the SBF build (devnet). Filter: `bun test tests/ -t "P-1's signers"`.
 * Version: 0.1.2 (Sprint 47's fix round: the admin's relabel, decision 13; 0.1.1, Sprint 47: the relabel refused at 1,
 *          ORCH 2026-11-24)
 * Sprint:  45 (the fix round); 47
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { ContestDecision, ContestStage } from "@brot/sdk/read";
import { buildAdminDecideContest, buildTeamOpenContest, buildTeamVoidCampaign } from "@brot/sdk/tx";

import { join, openPriceCampaign, readCampaign } from "./flows";
import type { RolesWorld } from "./free-openings";
import * as S from "./instructions-settlement";
import { P1_BYTE, p1World, version, type P1Switch } from "./p1-support";
import * as P from "./program";
import {
  closeCampaign,
  collectFee,
  finalize,
  moved,
  resolve,
  settleEntry,
  settlePrize,
  tallyAll,
} from "./sealed-flows";
import { accountData, expectError, expectOk, fundedWallet, send } from "./setup";

const NOTE = new Uint8Array(32).fill(45);
type How = "stale" | "no";

/** A kind 0 campaign opened with the switch at `on`, bakers on the sides `sides` names, resolved `how`, tallied. */
async function reviewed(on: P1Switch, how: How, sides: number[] = [P.Side.Yes, P.Side.No]) {
  const w = await p1World(on);
  const opened = await openPriceCampaign(w, w.creator, { expectedParamsVersion: await version(w) });
  expectOk(opened.sent);
  const { campaign } = opened;
  expect(accountData(w, campaign)[P1_BYTE]).toBe(on === 1 ? 1 : 0);
  const bakers: KeyPairSigner[] = [];
  for (const [i, side] of sides.entries()) {
    const baker = await fundedWallet(w);
    expectOk(await join(w, baker, campaign, { side, amount: BigInt(i + 1) * P.SOL }));
    bakers.push(baker);
  }
  await resolve(w, campaign, how);
  await tallyAll(
    w,
    campaign,
    bakers.map((b) => b.address),
  );
  return { w, campaign, bakers };
}

/** Every payout after the snapshot, then the close: what Brot kept, what the opener got back, what each baker got. */
async function settled(w: RolesWorld, campaign: Address, bakers: KeyPairSigner[]) {
  const c = readCampaign(w, campaign);
  const paid = [];
  for (const b of bakers) paid.push((await moved(w, [b.address], () => settleEntry(w, campaign, b.address))).gains[0]);
  const feeVault = await P.feeVaultPda();
  const kept = (await moved(w, [feeVault], () => collectFee(w, campaign))).gains[0];
  const back = (await moved(w, [w.creator.address], () => settlePrize(w, campaign, w.creator.address))).gains[0];
  let share = 0n;
  if (!readCampaign(w, campaign).creator_share_settled) {
    const vault = await P.vaultPda(campaign);
    const pay = () => send(w, [S.settleCreatorShareIx(campaign, vault, w.creator.address)]);
    share = (await moved(w, [w.creator.address], pay)).gains[0];
  }
  expectOk(await closeCampaign(w, campaign, w.creator.address));
  return {
    kept,
    back,
    share,
    paid,
    mode: c.settle_mode,
    prize: c.prize_lamports as bigint,
    fee: c.opening_fee_lamports,
  };
}

/** A team key voids the automatic void with `reason` (the snapshot runs with it). */
async function teamVoid(on: P1Switch, reason: number) {
  const { w, campaign, bakers } = await reviewed(on, "stale");
  const ix = await buildTeamVoidCampaign({ teamMember: w.team, campaign, reason, noteHash: NOTE });
  expectOk(await send(w, [ix]));
  expect(readCampaign(w, campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: reason });
  return settled(w, campaign, bakers);
}

/** A NO in review contested: a team key opens stage 1, sends it to the admin, and the admin voids it with `reason`. */
async function contestVoid(on: P1Switch, reason: number) {
  const { w, campaign, bakers } = await reviewed(on, "no");
  for (const stage of [ContestStage.Stage1, ContestStage.Stage2] as const)
    expectOk(await send(w, [await buildTeamOpenContest({ teamMember: w.team, campaign, stage })]));
  const decision = { admin: w.admin, campaign, decision: ContestDecision.Void, voidReason: reason, noteHash: NOTE };
  expectOk(await send(w, [await buildAdminDecideContest(decision)]));
  expect(readCampaign(w, campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: reason });
  return settled(w, campaign, bakers);
}

describe("P-1's signers and modes through the binary", () => {
  test("a team void naming StaleFeed: the opening fee goes back at 1, Brot keeps it at 0", async () => {
    const [zero, one] = [await teamVoid(0, P.VoidReason.StaleFeed), await teamVoid(1, P.VoidReason.StaleFeed)];
    expect([zero.kept, zero.back]).toEqual([zero.fee, zero.prize]);
    expect([one.kept, one.back]).toEqual([0n, one.prize + one.fee]);
    expect(one.paid).toEqual(zero.paid);
  });

  test("a team relabel to TeamOutsideCause: HouseFailureRelabel at 1 (Sprint 47), and it keeps the fee at 0", async () => {
    // Sprint 47 (section 7.10, ORCH 2026-11-24): the relabel would keep the fee P-1 returns, so it is refused at 1.
    const { w, campaign } = await reviewed(1, "stale");
    const ix = await buildTeamVoidCampaign({
      teamMember: w.team,
      campaign,
      reason: P.VoidReason.TeamOutsideCause,
      noteHash: NOTE,
    });
    expectError(await send(w, [ix]), "HouseFailureRelabel");
    const zero = await teamVoid(0, P.VoidReason.TeamOutsideCause);
    expect([zero.kept, zero.back]).toEqual([zero.fee, zero.prize]);
  });

  test("the admin's stage-2 relabel to TeamOutsideCause: HouseFailureRelabel at 1, and it keeps the fee at 0", async () => {
    // Sprint 47's fix round (section 7.10, ORCH 2026-11-24 decision 13): the admin takes the team's rule.
    for (const on of [1, 0] as const) {
      const { w, campaign, bakers } = await reviewed(on, "stale");
      for (const stage of [ContestStage.Stage1, ContestStage.Stage2] as const)
        expectOk(await send(w, [await buildTeamOpenContest({ teamMember: w.team, campaign, stage })]));
      const voidReason = P.VoidReason.TeamOutsideCause;
      const decision = { admin: w.admin, campaign, decision: ContestDecision.Void, voidReason, noteHash: NOTE };
      const sent = await send(w, [await buildAdminDecideContest(decision)]);
      if (on === 1) {
        expectError(sent, "HouseFailureRelabel");
        continue;
      }
      expectOk(sent);
      const zero = await settled(w, campaign, bakers);
      expect([zero.kept, zero.back]).toEqual([zero.fee, zero.prize]);
    }
  });

  test("the admin's contest void naming StaleFeed: the opening fee goes back at 1, Brot keeps it at 0", async () => {
    const [zero, one] = [await contestVoid(0, P.VoidReason.StaleFeed), await contestVoid(1, P.VoidReason.StaleFeed)];
    expect([zero.kept, zero.back]).toEqual([zero.fee, zero.prize]);
    expect([one.kept, one.back]).toEqual([0n, one.prize + one.fee]);
    expect(one.paid).toEqual(zero.paid);
  });

  test("a Split and a OneSided pot pay the same at 0 and at 1", async () => {
    for (const sides of [
      [P.Side.Yes, P.Side.No],
      [P.Side.No, P.Side.No],
    ]) {
      const run = async (on: P1Switch) => {
        const r = await reviewed(on, "no", sides);
        await finalize(r.w, r.campaign);
        return settled(r.w, r.campaign, r.bakers);
      };
      const [zero, one] = [await run(0), await run(1)];
      expect(zero.mode).toBe(sides[0] === sides[1] ? 2 : 1);
      expect(one).toEqual(zero);
    }
  });
});
