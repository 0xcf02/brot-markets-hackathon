/**
 * Purpose: stage 2 of a pot's contest (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.8; Q-15), through the binary in
 *          LiteSVM: the team's escalation, then `admin_pot_decide`: the admin confirms the stored result or voids the
 *          whole question, never another winner, never after its deadline, and never relabels a house failure (6377).
 *          Needs the SBF build. Filter: `bun test tests/ -t "pot decision"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { contested, FROM, STAGE2 } from "./questions-pot-contested";
import { booksEqualVault, potConfirmIx, potContestIx, potDecideIx, potVoidIx, recordAll } from "./questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "./questions-pot-kit";
import { expectError, expectOk, now, send, setTime } from "./setup";

describe("pot decision", () => {
  test("the team's escalation and the admin's decision: confirm keeps the winners, void voids the whole question", async () => {
    const { w, o, endsAt } = await contested();
    expectError(await send(w, [await potContestIx(w.team, o.pot, 1)]), "ContestAlreadyOpen");
    expectError(await send(w, [await potContestIx(w.creator, o.pot, 2)]), "NotTeamMember");
    expectError(await send(w, [await potContestIx(w.team, o.pot, 3)]), "BadInstructionData");
    expectError(await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Confirm)]), "WrongContestStage");
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 2)]));
    expect(readPot(w, o.pot).contest_stage_ends_at).toBe(now(w.client) + STAGE2);
    expectError(await send(w, [await potContestIx(w.team, o.pot, 2)]), "WrongContestStage");
    expect(endsAt > 0n).toBe(true);

    const outside = P.VoidReason.TeamOutsideCause;
    expectError(await send(w, [await potDecideIx(w.team, o.pot, P.ContestDecision.Confirm)]), "NotAdmin");
    expectError(await send(w, [await potDecideIx(w.admin, o.pot, 2)]), "InvalidContestDecision");
    expectError(
      await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Confirm, outside)]),
      "ConfirmWithVoidReason",
    );
    expectError(
      await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Void, P.VoidReason.None)]),
      "VoidReasonNotForTeam",
    );
    // The admin voids a decided question with any team reason: every entry is voided, no other winner is written.
    const winners = readCake(w, o.cake).winners;
    const sent = expectOk(await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Void, outside)]));
    expect(sent.events.map((e) => [e.name, e.data.decision, e.data.void_reason])).toEqual([
      ["PotContestDecided", P.ContestDecision.Void, outside],
    ]);
    const pot = readPot(w, o.pot);
    expect([pot.status, pot.void_reason, pot.final_at]).toEqual([P.Status.Contested, outside, now(w.client)]);
    expect(readCake(w, o.cake).winners).toBe(winners);
    expectError(await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Confirm)]), "PotAlreadyFinal");
    expect(booksEqualVault(w, o)).toBe(true);
  });

  test("stage 2 confirms before its deadline and not after; a stored house failure is never relabelled (6377)", async () => {
    const a = await contested();
    expectOk(await send(a.w, [await potContestIx(a.w.team, a.o.pot, 2)]));
    const ends = readPot(a.w, a.o.pot).contest_stage_ends_at as bigint;
    setTime(a.w.client, ends);
    expectError(
      await send(a.w, [await potDecideIx(a.w.admin, a.o.pot, P.ContestDecision.Confirm)]),
      "ContestDeadlinePassed",
    );
    setTime(a.w.client, ends - 1n);
    expectOk(await send(a.w, [await potDecideIx(a.w.admin, a.o.pot, P.ContestDecision.Confirm)]));
    expect([readPot(a.w, a.o.pot).void_reason, readPot(a.w, a.o.pot).final_at]).toEqual([P.VoidReason.None, ends - 1n]);

    // A void nobody recorded for: the measures lapse, `MissedWindow`, a house failure by the pot's table.
    const w = await potWorld();
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    expectOk((await recordAll(w, o, 0, FROM)).sent);
    setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 86_400n + 1n);
    expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
    expect(readPot(w, o.pot).void_reason).toBe(P.VoidReason.MissedWindow);
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 2)]));
    const relabel = await potDecideIx(w.admin, o.pot, P.ContestDecision.Void, P.VoidReason.TeamOutsideCause);
    expectError(await send(w, [relabel]), "HouseFailureRelabel");
    expectOk(await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Void, P.VoidReason.TeamHouseFailure)]));
    expectError(await send(w, [await potVoidIx(w.team, o.pot, P.VoidReason.MissedWindow)]), "TeamKeyOutsideReview");
    expectError(await send(w, [await potConfirmIx(w.team, o.pot)]), "TeamKeyOutsideReview");
  });
});
