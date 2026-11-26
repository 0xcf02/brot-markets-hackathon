/**
 * Purpose: the security red team's third file for Sprint 50 lane qp: every exit of the review and of the contest that the
 *          lane's own tests never take into `pot_finalize` (a team key's relabel of an automatic void, each class; a
 *          stage 1 nobody re-read; the team's escalation; the admin's confirm and void; a stage 2 nobody decided; a
 *          contested pot with no entry), each settled and closed by the program, I25 after every instruction. Run from
 *          the worktree root through heavy.sh.
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import {
  joinPot,
  potAddPrizeIx,
  potContestIx,
  potDecideIx,
  potVoidIx,
  recordAll,
} from "./questions-pot-flow";
import { contested, STAGE1, STAGE2 } from "./questions-pot-contested";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import {
  gone,
  potCloseIx,
  potFinalizeIx,
  settleAll,
} from "./questions-pot-settle-kit";
import {
  expectError,
  expectOk,
  fundedWallet,
  send,
  setTime,
} from "./setup";
import { USD, usdcBaker } from "./usdc-support";

type R = Awaited<ReturnType<typeof ready>>;
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];

/** A pot with three entries and a sponsor's prize whose Cake voided itself: a stale measure, or an unreadable baseline. */
async function voided(usdc: boolean, kind: "house" | "outside") {
  const w = await potWorld();
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const [b0, b1, b2, sponsor] = [await baker(), await baker(), await baker(), await baker()];
  const at = await openPot(w, ask(w, { usdc }));
  expectOk(at.sent);
  expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
  expectOk((await recordAll(w, at, 0, kind === "outside" ? [0n, ...FROM.slice(1)] : FROM)).sent);
  expectOk(await joinPot(w, b0, at, 0, unit));
  expectOk(await joinPot(w, b1, at, 1, 2n * unit));
  expectOk(await joinPot(w, b2, at, 2, unit));
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, at, 1, FROM, kind === "house" ? 61n : undefined)).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  const bakers = [b0, b1, b2].map((b) => b.address);
  return { w, at, b0, b1, b2, sponsor, bakers, entries: [], log: [] } as unknown as R;
}

/** Settles and closes; returns the Pot as it stood before the close, and each step's events by label. */
async function finish(r: R, tally: "before" | "after") {
  const creator = readPot(r.w, r.at.pot).creator;
  const flow = { sponsors: [r.sponsor.address], payer: creator, tally, stopBeforeClose: true };
  const log = await settleAll(r.w, r.at, r.bakers, flow);
  const pot = readPot(r.w, r.at.pot);
  expectOk(await send(r.w, [await potCloseIx(r.w, r.at, creator)]));
  for (const account of [r.at.pot, r.at.vault, r.at.cake, r.at.question]) expect(gone(r.w, account)).toBe(true);
  const event = (label: string, name: string) =>
    log.filter((l) => l.label === label).map((l) => l.sent.events.find((e) => e.name === name)!.data);
  return { pot, event };
}

for (const usdc of [false, true]) {
  const name = usdc ? "USDC" : "SOL";
  describe(`red team: review and contest exits, ${name}`, () => {
    test("a team key relabels an automatic void as a technical failure: everything back, the opening fee included", async () => {
      const r = await voided(usdc, "outside");
      expect(readPot(r.w, r.at.pot).void_reason).toBe(P.VoidReason.UnreadableAccount);
      expectOk(await send(r.w, [await potVoidIx(r.w.team, r.at.pot, P.VoidReason.TeamHouseFailure)]));
      const f = await finish(r, "after");
      expect([f.pot.settle_mode, f.pot.void_reason, f.pot.winners]).toEqual([3, P.VoidReason.TeamHouseFailure, 0]);
      expect(f.event("pot_collect_fee", "PotFeeCollected")[0]!.fee).toBe(0n);
      const prize = f.event("pot_settle_prize", "PotPrizeSettled")[0]!;
      expect([prize.amount, prize.opening_fee_returned]).toEqual([f.pot.prize_lamports, f.pot.opening_fee]);
      expect((f.pot.opening_fee as bigint) > 0n).toBe(true);
      const sponsor = f.event("pot_settle_sponsor_prize", "PotPrizeSettled")[0]!;
      expect((sponsor.brot_part as bigint) > 0n).toBe(true);
      for (const e of f.event("pot_settle_entry", "PotEntrySettled")) expect(e.net).toBe(0n);
    });

    test("an outside cause over an unreadable account keeps the opening fee; over a stale feed it is refused", async () => {
      const house = await voided(usdc, "house");
      expect(readPot(house.w, house.at.pot).void_reason).toBe(P.VoidReason.StaleFeed);
      const relabel = await potVoidIx(house.w.team, house.at.pot, P.VoidReason.TeamOutsideCause);
      expectError(await send(house.w, [relabel]), "HouseFailureRelabel");
      const r = await voided(usdc, "outside");
      expectOk(await send(r.w, [await potVoidIx(r.w.team, r.at.pot, P.VoidReason.TeamOutsideCause)]));
      const f = await finish(r, "before");
      expect([f.pot.settle_mode, f.pot.void_reason]).toEqual([3, P.VoidReason.TeamOutsideCause]);
      expect(f.event("pot_collect_fee", "PotFeeCollected")[0]!.fee).toBe(f.pot.opening_fee);
      const prize = f.event("pot_settle_prize", "PotPrizeSettled")[0]!;
      expect([prize.amount, prize.opening_fee_returned]).toEqual([f.pot.prize_lamports, 0n]);
      expect((f.event("pot_settle_sponsor_prize", "PotPrizeSettled")[0]!.brot_part as bigint) > 0n).toBe(true);
    });

    test("a decided result is never voided by a team key in the review", async () => {
      const r = await ready(usdc, "review");
      const ix = await potVoidIx(r.w.team, r.at.pot, P.VoidReason.TeamHouseFailure);
      expectError(await send(r.w, [ix]), "TeamVoidNotAutomatic");
    });

    test("a contest nobody re-read lapses to the stored result, finalized from Contested", async () => {
      const r = await ready(usdc, "review");
      expectOk(await send(r.w, [await potContestIx(r.w.team, r.at.pot, 1)]));
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "PotNotFinal");
      const ends = readPot(r.w, r.at.pot).contest_stage_ends_at as bigint;
      setTime(r.w.client, ends + STAGE2 - 1n);
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "PotNotFinal");
      setTime(r.w.client, ends + STAGE2);
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "NotTallied");
      const f = await finish(r, "before");
      expect([f.pot.settle_mode, f.pot.backstop, f.pot.winners]).toEqual([0, 0, 0b010]);
      expect(STAGE1 > 0n).toBe(true);
    });

    test("the admin's confirm at stage 2 keeps the winners; its void refunds everyone", async () => {
      const a = await ready(usdc, "review");
      expectOk(await send(a.w, [await potContestIx(a.w.team, a.at.pot, 1)]));
      expectOk(await send(a.w, [await potContestIx(a.w.team, a.at.pot, 2)]));
      expectError(await send(a.w, [await potFinalizeIx(a.at)]), "PotNotFinal");
      expectOk(await send(a.w, [await potDecideIx(a.w.admin, a.at.pot, P.ContestDecision.Confirm)]));
      const kept = await finish(a, "before");
      expect([kept.pot.settle_mode, kept.pot.winners]).toEqual([0, 0b010]);

      const b = await ready(usdc, "review");
      expectOk(await send(b.w, [await potContestIx(b.w.team, b.at.pot, 1)]));
      expectOk(await send(b.w, [await potContestIx(b.w.team, b.at.pot, 2)]));
      const reason = P.VoidReason.TeamHouseFailure;
      expectOk(await send(b.w, [await potDecideIx(b.w.admin, b.at.pot, P.ContestDecision.Void, reason)]));
      const out = await finish(b, "after");
      expect([out.pot.settle_mode, out.pot.void_reason, out.pot.winners]).toEqual([3, reason, 0]);
      for (const e of out.event("pot_settle_entry", "PotEntrySettled")) expect(e.net).toBe(0n);
    });

    test("a stage 2 nobody decided lapses to the stored result; 30 days later it is the backstop", async () => {
      const r = await ready(usdc, "review");
      expectOk(await send(r.w, [await potContestIx(r.w.team, r.at.pot, 1)]));
      expectOk(await send(r.w, [await potContestIx(r.w.team, r.at.pot, 2)]));
      const ends = readPot(r.w, r.at.pot).contest_stage_ends_at as bigint;
      setTime(r.w.client, ends);
      const f = await finish(r, "before");
      expect([f.pot.settle_mode, f.pot.backstop]).toEqual([0, 0]);

      const late = await ready(usdc, "review");
      expectOk(await send(late.w, [await potContestIx(late.w.team, late.at.pot, 1)]));
      expectOk(await send(late.w, [await potContestIx(late.w.team, late.at.pot, 2)]));
      const lateEnds = readPot(late.w, late.at.pot).contest_stage_ends_at as bigint;
      setTime(late.w.client, lateEnds + 2_592_000n);
      const g = await finish(late, "after");
      expect([g.pot.settle_mode, g.pot.backstop, g.pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
    });
  });
}

describe("red team: a contested pot with no entry", () => {
  test("USDC: it leaves Contested straight to Settled and closes", async () => {
    const c = await contested(true);
    setTime(c.w.client, c.endsAt + STAGE2);
    expectOk(await send(c.w, [await potFinalizeIx(c.o)]));
    const pot = readPot(c.w, c.o.pot);
    expect([pot.status, pot.settle_mode, pot.entry_count]).toEqual([P.Status.Settled, 3, 0]);
    const log = await settleAll(c.w, c.o, [], { payer: pot.creator, cancelled: true });
    expect(log.at(-1)!.label).toBe("pot_close");
    expect(gone(c.w, c.o.pot) && gone(c.w, c.o.tokenVault)).toBe(true);
  });
});
