/**
 * Purpose: R3's money paths through the whole settlement (QUESTION-FORMATS-SPEC 1.0.8 sections 7.8 and 8.3; Sprint 55's fix round, the red
 *          team's L-RT1 and M-RT1): question 121 with a YES baker and a NO baker at the opening and a YES baker 2,000 s later, the same
 *          total at the line, and the crossing's TIME the poster names: between the joins (the honest row, the late join is returned
 *          whole), at the Clock record (nobody late, the late YES baker is paid as a winner) and at the Cake's creation (every join
 *          late: everybody back, no fee, the campaign still reads YES). Then a false total in review: the contest reaches stage 2,
 *          where the admin can only confirm or void, never invert or correct. Needs the SBF build. Filter: `bun test tests/ -t "R3 money"`.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger; the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { KeyPairSigner } from "@solana/kit";

import { ContestDecision, ContestStage } from "@brot/sdk/read";
import {
  buildAdminDecideContest,
  buildResolveCampaign,
  buildSettleEntry,
  buildTallyLateJoins,
  buildTeamOpenContest,
} from "@brot/sdk/tx";

import { join, readCampaign, readEntry } from "./flows";
import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { bake } from "./questions-clock-settle";
import { ask, ledgerPostIx, ledgerWorld, openLedger, postOf, rangeOf, recordClock } from "./questions-ledger-kit";
import { balance, expectError, expectOk, fundedWallet, now, send } from "./setup";
import { tallyAndFinalize } from "./vouchers";

/** Question 121 opened; A joins YES and B NO at the opening, C joins YES 2,000 s later; the Clock record 10 s after the deadline. */
async function threeBakers() {
  const { w, poster } = await ledgerWorld();
  const a = ask(121, w, []);
  const o = await openLedger(w, a);
  expectOk(o.sent);
  const t0 = now(w.client);
  const { bakers, spent } = await bake(w, o.campaign, false);
  later(w, 2_000n);
  const c = await fundedWallet(w);
  const before = balance(w, c.address);
  expectOk(await join(w, c, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  const paidIn = before - balance(w, c.address);
  expectOk(await recordClock(w, a, o.cake, o.campaign));
  return { w, poster, a, o, t0, bakers: [...bakers, c], spent: [...spent, paidIn] };
}

/** The post at the line, crossed, with the crossing named by `pick`, then the resolution of the Cake and the campaign. */
async function postedAt(
  s: Awaited<ReturnType<typeof threeBakers>>,
  pick: (r: ReturnType<typeof rangeOf>, t0: bigint) => [bigint, bigint],
) {
  const r = rangeOf(s.w, s.o.cake);
  const [crossing_slot, crossing_time] = pick(r, s.t0);
  const args = postOf(s.w, s.o.cake, [s.a.line!, 0n], { crossed: true, crossing_slot, crossing_time });
  expectOk(await send(s.w, [await ledgerPostIx(s.poster, s.o.cake, s.o.campaign, args)]));
  expectOk(await send(s.w, [cakeResolveIx(s.o.cake, s.o.campaign)]));
  expectOk(await send(s.w, [buildResolveCampaign({ campaign: s.o.campaign, metricAccount: s.o.cake })]));
}

/** Tallied, finalized after the review and settled: what each baker received net of what it paid in, and the campaign. */
async function settled(s: Awaited<ReturnType<typeof threeBakers>>) {
  later(s.w, 61n); // the kind 19 arm's cut-off waits 60 s past the crossing's time
  await tallyAndFinalize(
    s.w,
    s.o.campaign,
    s.bakers.map((b: KeyPairSigner) => b.address),
  );
  const net: bigint[] = [];
  for (const [i, b] of s.bakers.entries()) {
    const before = balance(s.w, b.address);
    expectOk(await send(s.w, [await buildSettleEntry({ campaign: s.o.campaign, baker: b.address })]));
    net.push(balance(s.w, b.address) - before - s.spent[i]!);
  }
  return { net, k: readCampaign(s.w, s.o.campaign) };
}

describe("R3 money: the crossing's time is the poster's word, the review can only confirm or void", () => {
  test("a join after the crossing is returned whole: the honest row (the YES winner is paid the NO baker's stake less Brot's 10%)", async () => {
    const s = await threeBakers();
    await postedAt(s, (r, t0) => [r.from_slot, t0 + 1_000n]);
    const { net, k } = await settled(s);
    expect([k.outcome, k.late_yes, k.late_no]).toEqual([P.Outcome.Yes, P.SOL, 0n]);
    expect(k.fee_total).toBe(100_000_000n);
    // A (YES, early) +0.88 SOL, B (NO) loses its 1 SOL, C (YES, 2,000 s after the crossing) gets exactly what it paid in.
    expect(net).toEqual([880_000_000n, -P.SOL, 0n]);
  });

  test("the crossing named at the Clock record: nobody is late and the late YES baker is paid as a winner (the poster's word moves the amounts)", async () => {
    const s = await threeBakers();
    await postedAt(s, (r) => [r.to_slot, r.clockTime]);
    const { net, k } = await settled(s);
    expect([k.late_yes, k.late_no, k.fee_total]).toEqual([0n, 0n, 100_000_000n]);
    expect(net).toEqual([435_000_000n, -P.SOL, 435_000_000n]);
  });

  test("the crossing named at the Cake's creation: every join is late, everybody is returned whole, Brot keeps nothing, and the campaign still reads YES", async () => {
    const s = await threeBakers();
    await postedAt(s, (r) => [r.from_slot, r.createdAt]);
    const { net, k } = await settled(s);
    expect([k.outcome, k.late_yes, k.late_no, k.fee_total]).toEqual([P.Outcome.Yes, 2n * P.SOL, P.SOL, 0n]);
    expect(net).toEqual([0n, 0n, 0n]);
  });

  test("a false total reaches stage 2 of the contest, where the admin can confirm or void and never invert", async () => {
    const s = await threeBakers();
    // The truth, say, is YES at the line; the poster posts one below it: NO.
    const args = postOf(s.w, s.o.cake, [s.a.line! - 1n, 0n]);
    expectOk(await send(s.w, [await ledgerPostIx(s.poster, s.o.cake, s.o.campaign, args)]));
    expectOk(await send(s.w, [cakeResolveIx(s.o.cake, s.o.campaign)]));
    expectOk(await send(s.w, [buildResolveCampaign({ campaign: s.o.campaign, metricAccount: s.o.cake })]));
    expect(readCampaign(s.w, s.o.campaign).outcome).toBe(P.Outcome.No);
    for (const b of s.bakers) {
      const e = await readEntry(s.w, s.o.campaign, b.address);
      expectOk(
        await send(s.w, [
          await buildTallyLateJoins({
            campaign: s.o.campaign,
            baker: b.address,
            from: Number(e.joins_tallied),
            to: Number(e.join_count),
          }),
        ]),
      );
    }
    // A re-read cannot prove an R3 total: the contest goes straight to stage 2 through the team's two acts.
    for (const stage of [ContestStage.Stage1, ContestStage.Stage2] as const) {
      expectOk(await send(s.w, [await buildTeamOpenContest({ teamMember: s.w.team, campaign: s.o.campaign, stage })]));
    }
    const decide = (decision: ContestDecision, voidReason = 0) =>
      buildAdminDecideContest({
        admin: s.w.admin,
        campaign: s.o.campaign,
        decision,
        voidReason,
        noteHash: new Uint8Array(32).fill(7),
      });
    // No decision inverts the stored result: byte 2 does not exist (InvalidContestDecision).
    const invert = await decide(ContestDecision.Confirm);
    const bytes = Uint8Array.from(invert.data ?? []);
    bytes[1] = 2;
    expectError(await send(s.w, [{ ...invert, data: bytes }]), "InvalidContestDecision");
    // The one correction stage 2 has is a void, which returns everybody what they paid in.
    expectOk(await send(s.w, [await decide(ContestDecision.Void, 4)]));
    expect(readCampaign(s.w, s.o.campaign).outcome).toBe(P.Outcome.Void);
  });
});
