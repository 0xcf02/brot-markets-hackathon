/**
 * Purpose: the fix round's C1 proofs of the two reviewers, turned round (Sprint 51; red team `rt1` B and `rt4` D, diff audit
 *          `measure-wins`): a true touch is never overridden by a plain price record of another subject, a percent race's
 *          stage 1 can still be made over its book, and nothing changes a race's winner six days after an early close. Each
 *          asserts the true result; before the fix each asserted the defect (BTC alone at minute 0). Needs the SBF build.
 *          Filter: `bun test tests/ -t "race plain proofs"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { describe, expect, test } from "bun:test";

import { cakeRecordIx, cakeResolveIx, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { joinPot, potContestIx, potRereadIx } from "./questions-pot-flow";
import { E8, FIXTURE, readPot } from "./questions-pot-kit";
import { book, clockAt, installLive, LIVE, openRace, recordPrices, resolveAtClose, touch } from "./questions-new-kit";
import * as P from "./program";
import { expectError, expectOk, fundedWallet, send } from "./setup";

describe("race plain proofs", () => {
  test("a percent race: SOL truly touches ten minutes before the deadline; a plain measure of BTC at the deadline is refused, SOL wins alone, and stage 1 can be made", async () => {
    const r = await openRace({ percent: true });
    const { w, at, deadline } = r;
    expectOk(await recordPrices(w, at, 0, [LIVE.BTC, LIVE.SOL], r.feeds));
    const honest = await fundedWallet(w, 1_000n);
    const other = await fundedWallet(w, 1_000n);
    await installLive(w, r.feeds);
    expectOk(await joinPot(w, honest, at, 1, 10n * P.SOL, { live: r.live }));
    expectOk(await joinPot(w, other, at, 0, P.SOL, { live: r.live }));
    const t = deadline - 600n;
    clockAt(w, t + 30n);
    expectOk(await touch(w, at, 1, "SOL", t, 132n * E8));
    const first = book(w, at);
    clockAt(w, deadline + 5n);
    const [btc] = await proofsAt(w, deadline, [[FIXTURE.BTC, LIVE.BTC]]);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b01, [btc!])]), "BadInstructionData");
    expect(book(w, at).closes).toBe(first.closes);
    expectOk(await resolveAtClose(w, at));
    const cake = readCake(w, at.cake);
    expect([cake.winners, cake.event_at]).toEqual([0b010, t]);
    // The review can repair what it has to: stage 1's page over the book (the baselines and the touch) agrees with it.
    expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
    const [b0, b1] = await proofsAt(w, r.opens, [
      [FIXTURE.BTC, LIVE.BTC],
      [FIXTURE.SOL, LIVE.SOL],
    ]);
    const [sol] = await proofsAt(w, t, [[FIXTURE.SOL, 132n * E8]]);
    clockAt(w, readPot(w, at.pot).contest_stage_ends_at as bigint);
    expectOk(await send(w, [await potRereadIx(at, [b0!, b1!, sol!])]));
    expect(readPot(w, at.pot).stage_one_result).toBe(1);
  });

  test("the book closed six days before with one touch: a plain measure of BTC at the deadline is refused, and the winner stays", async () => {
    const r = await openRace();
    const { w, at, opens, deadline } = r;
    const t = opens + 1_200n;
    clockAt(w, t + 30n);
    expectOk(await touch(w, at, 1, "SOL", t, 141n * E8));
    const closed = book(w, at);
    expect(closed.closes < deadline).toBe(true);
    clockAt(w, deadline + 5n);
    expect((await touch(w, at, 0, "BTC", t - 60n, 100_001n * E8)).ok).toBe(false);
    const [atDeadline] = await proofsAt(w, deadline, [[FIXTURE.BTC, LIVE.BTC]]);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b01, [atDeadline!])]), "BadInstructionData");
    const [base] = await proofsAt(w, opens, [[FIXTURE.BTC, LIVE.BTC]]);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 0, 0b01, [base!])]), "BadInstructionData");
    expect(book(w, at).closes).toBe(closed.closes);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    const cake = readCake(w, at.cake);
    expect([cake.winners, cake.event_at]).toEqual([0b010, t]);
  });

  test("a true early touch is not overridden: SOL touched, then a plain measure of BTC at the deadline is refused and SOL wins alone", async () => {
    const r = await openRace({ percent: true });
    const { w, at, deadline } = r;
    expectOk(await recordPrices(w, at, 0, [LIVE.BTC, LIVE.SOL], r.feeds));
    const t0 = deadline - 2_400n;
    clockAt(w, t0 + 30n);
    expectOk(await touch(w, at, 1, "SOL", t0, 132n * E8));
    expect(book(w, at).closes > deadline).toBe(true);
    clockAt(w, deadline + 5n);
    const [proof] = await proofsAt(w, deadline, [[FIXTURE.BTC, LIVE.BTC]]);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b01, [proof!])]), "BadInstructionData");
    expectOk(await resolveAtClose(w, at));
    expect([readCake(w, at.cake).winners, readCake(w, at.cake).event_at]).toEqual([0b010, t0]);
  });
});
