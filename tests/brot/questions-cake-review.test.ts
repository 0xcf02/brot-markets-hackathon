/**
 * Purpose: a kind 19 campaign in review and contest (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 5.3, 7.8 and 7.10),
 *          through the binary in LiteSVM: stage 1's `reread_campaign` re-proving the Cake's four price records (the
 *          proof slot and three extra proofs): the same proofs pay after stage 1's 24 hours, another price at a moment
 *          or too few proofs send it to stage 2, a proof of another feed refuses the re-read, and a Cake on stake pools
 *          goes to stage 2 at once, since an epoch's value read again later proves nothing; and `LateRule::of`'s kind 19
 *          arm, which returns whole every join at or after the Cake's `info_at` and none when it is zero. The relabel
 *          refusal: ./questions-cake-relabel.test.ts. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kind 19 review"`.
 * Version: 0.1.1 (Sprint 47's fix round: the pool Cake's stage 2, the relabel moved out, coordinator L-6(c))
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { ContestStage } from "@brot/sdk/read";
import { buildRereadCampaign, buildResolveCampaign, buildTeamOpenContest } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later, minuteOf, openCake, proofsAt } from "./questions-cake-flow";
import { cakeWorld, Format, onGrid, Source, type CakeAsk, type Subject } from "./questions-cake-kit";
import { capturedTotals, clockInEpoch, E, poolWorld, setPool } from "./questions-cake-pools";
import { patchCake } from "./questions-cake-read";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { tallyAll } from "./sealed-flows";

const E8 = 100_000_000n;
const SOL = "pyth-sol-usd-devnet";
const ETH = "pyth-eth-usd-devnet";

/** A paid SOL-against-ETH duel with every price recorded (SOL +10%, ETH +5%), resolved YES, in review. */
async function inReview() {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: onGrid(t0 + 7n * P.DAY),
  };
  const o = await openCake(w, ask);
  expectOk(o.sent);
  const baker = await fundedWallet(w);
  expectOk(await join(w, baker, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
  const opens = minuteOf(t0);
  const base = await proofsAt(w, opens, [
    [SOL, 100n * E8],
    [ETH, 3_000n * E8],
  ]);
  expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, base)]));
  setTime(w.client, ask.deadlineAt + 5n);
  const meas = await proofsAt(w, ask.deadlineAt, [
    [SOL, 110n * E8],
    [ETH, 3_150n * E8],
  ]);
  expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, meas)]));
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
  await tallyAll(w, o.campaign, [baker.address]);
  // In subject order, each subject's baseline before its measure.
  const proofs = [base[0]!, meas[0]!, base[1]!, meas[1]!];
  return { w, o, ask, opens, proofs };
}

/** `reread_campaign` with `proofs`: the first in the proof slot, the rest after the six slots. */
async function rereadIx(campaign: Address, cake: Address, proofs: Address[]): Promise<Instruction> {
  const ix = await buildRereadCampaign({ campaign, metricAccount: cake, proofAccount: proofs[0] });
  const extra = proofs.slice(1).map((address) => ({ address, role: AccountRole.READONLY }));
  return { ...ix, accounts: [...(ix.accounts ?? []), ...extra] };
}

const contest = async (s: Awaited<ReturnType<typeof inReview>>) =>
  expectOk(
    await send(s.w, [
      await buildTeamOpenContest({ teamMember: s.w.team, campaign: s.o.campaign, stage: ContestStage.Stage1 }),
    ]),
  );

describe("kind 19 review", () => {
  test("stage 1 re-proves the four price records: the same proofs pay once stage 1's 24 hours are over", async () => {
    const s = await inReview();
    await contest(s);
    const ix = await rereadIx(s.o.campaign, s.o.cake, s.proofs);
    expectError(await send(s.w, [ix]), "RereadBeforeTimelock");
    setTime(s.w.client, (readCampaign(s.w, s.o.campaign).contest_ends_at as bigint) + 1n);
    expectOk(await send(s.w, [ix]));
    expect(readCampaign(s.w, s.o.campaign).status).toBe(P.Status.Settling);
  });

  test("another price at a moment, or too few proofs, send it to stage 2; another feed's proof refuses it", async () => {
    const s = await inReview();
    await contest(s);
    const [other] = await proofsAt(s.w, s.ask.deadlineAt, [[SOL, 120n * E8]]);
    const swapped = [s.proofs[0]!, other!, s.proofs[2]!, s.proofs[3]!];
    const [btc] = await proofsAt(s.w, s.opens, [["pyth-btc-usd-devnet", E8]]);
    expectError(
      await send(s.w, [await rereadIx(s.o.campaign, s.o.cake, [btc!, ...s.proofs.slice(1)])]),
      "PriceWrongFeed",
    );
    expectOk(await send(s.w, [await rereadIx(s.o.campaign, s.o.cake, swapped)]));
    expect(readCampaign(s.w, s.o.campaign).contest_stage).toBe(ContestStage.Stage2);
    const t = await inReview();
    await contest(t);
    expectOk(await send(t.w, [await rereadIx(t.o.campaign, t.o.cake, t.proofs.slice(0, 3))]));
    expect(readCampaign(t.w, t.o.campaign).contest_stage).toBe(ContestStage.Stage2);
  });

  test("a Cake on stake pools goes to stage 2 at once: an epoch's value read again later proves nothing", async () => {
    const { w, T, order, ask } = await poolWorld();
    const subjects = order.map((p, group): Subject => ({ source: Source.StakePoolYield, group, pool: p.at }));
    const o = await openCake(w, ask(subjects));
    expectOk(o.sent);
    for (const [epoch, what] of [
      [E + 1n, 0],
      [E + 3n, 1],
    ] as const) {
      clockInEpoch(w, epoch, 10n, T);
      for (const p of order) setPool(w, p, epoch, capturedTotals(p).total, capturedTotals(p).supply);
      expectOk(
        await send(w, [
          cakeRecordIx(
            o.cake,
            o.campaign,
            what,
            0b11,
            order.map((p) => p.at),
          ),
        ]),
      );
    }
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
    const open = { teamMember: w.team, campaign: o.campaign, stage: ContestStage.Stage1 as const };
    expectOk(await send(w, [await buildTeamOpenContest(open)]));
    expectOk(await send(w, [await rereadIx(o.campaign, o.cake, [])]));
    expect(readCampaign(w, o.campaign).contest_stage).toBe(ContestStage.Stage2);
  });

  test("the late arm: a YES whose Cake gives info_at returns whole every join at or after it; info_at zero none", async () => {
    for (const infoAt of [true, false]) {
      const w = await cakeWorld();
      const t0 = now(w.client);
      const ask: CakeAsk = {
        format: Format.Duel,
        subjects: [
          { source: Source.PythPrice, group: 0, feed: "SOL" },
          { source: Source.PythPrice, group: 1, feed: "ETH" },
        ],
        deadlineAt: onGrid(t0 + 7n * P.DAY),
      };
      const o = await openCake(w, ask);
      expectOk(o.sent);
      const [early, lateYes, lateNo] = [await fundedWallet(w), await fundedWallet(w), await fundedWallet(w)];
      expectOk(await join(w, early, o.campaign, { side: P.Side.Yes, amount: P.SOL }));
      later(w, 100n);
      expectOk(await join(w, lateYes, o.campaign, { side: P.Side.Yes, amount: 2n * P.SOL }));
      expectOk(await join(w, lateNo, o.campaign, { side: P.Side.No, amount: 3n * P.SOL }));
      const base = await proofsAt(w, minuteOf(t0), [
        [SOL, 100n * E8],
        [ETH, 3_000n * E8],
      ]);
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, base)]));
      setTime(w.client, ask.deadlineAt + 5n);
      const meas = await proofsAt(w, ask.deadlineAt, [
        [SOL, 110n * E8],
        [ETH, 3_000n * E8],
      ]);
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, meas)]));
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      // No source of this build records an event, so the test writes the crossing an R3 post would give.
      if (infoAt) patchCake(w, o.cake, { info_at: t0 + 50n });
      expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
      const c0 = readCampaign(w, o.campaign);
      expect([c0.outcome, c0.publish_time]).toEqual([P.Outcome.Yes, infoAt ? t0 + 50n : 0n]);
      await tallyAll(w, o.campaign, [early.address, lateYes.address, lateNo.address]);
      const c = readCampaign(w, o.campaign);
      expect([c.late_yes, c.late_no]).toEqual(infoAt ? [2n * P.SOL, 3n * P.SOL] : [0n, 0n]);
    }
  });
});
