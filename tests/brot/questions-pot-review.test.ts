/**
 * Purpose: a pot's review window (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1, 7.8 and 7.10; Q-15: one review for
 *          the whole question), through the binary in LiteSVM: a team key confirms or voids inside the window and
 *          never after it; it voids only a result the Cake resolved as a void, never a decided one, and never
 *          relabels a house failure as an outside cause (6377); a team key that opened a house pot acts on it by no
 *          instruction (6250); and no act runs on a question already final (6355). Needs the SBF build. Filter:
 *          `bun test tests/ -t "pot review"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { CakeState } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import {
  booksEqualVault,
  joinPot,
  potConfirmIx,
  potContestIx,
  potDecideIx,
  potVoidIx,
  recordAll,
  resolvePot,
} from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [63_000n * E8, 110n * E8, 2_940n * E8];

/** A paid SOL pot with one join, resolved with SOL the winner. */
async function decided(path: "paid" | "house" = "paid") {
  const w = await potWorld();
  const o = await openPot(w, ask(w), path, path === "house" ? { opener: w.team } : {});
  expectOk(o.sent);
  expectOk(await joinPot(w, await fundedWallet(w), o, 1, P.SOL));
  await resolvePot(w, o, FROM, TO);
  return { w, o };
}

/** A pot whose first baseline proof came more than 60 s late: the Cake voids `StaleFeed` before the deadline. */
async function staleVoid() {
  const w = await potWorld();
  const o = await openPot(w, ask(w));
  expectOk(o.sent);
  expectOk(await joinPot(w, await fundedWallet(w), o, 0, P.SOL));
  setTime(w.client, now(w.client) + 200n);
  expectOk((await recordAll(w, o, 0, FROM, 90n)).sent);
  expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
  return { w, o };
}

describe("pot review", () => {
  test("a stale baseline voids the Cake at once and puts the pot in review as a house failure", async () => {
    const { w, o } = await staleVoid();
    const pot = readPot(w, o.pot);
    expect(readCake(w, o.cake).state).toBe(CakeState.Void);
    expect([pot.status, pot.void_reason, pot.final_at]).toEqual([P.Status.InReview, P.VoidReason.StaleFeed, 0n]);
    expect(pot.review_ends_at).toBe(now(w.client) + 43_200n);
    expect(booksEqualVault(w, o)).toBe(true);
  });

  test("a team key relabels a void inside the window, but never a house failure as an outside cause (6377)", async () => {
    const { w, o } = await staleVoid();
    expectError(await send(w, [await potVoidIx(w.team, o.pot, P.VoidReason.TeamOutsideCause)]), "HouseFailureRelabel");
    expectError(
      await send(w, [await potVoidIx(w.team, o.pot, P.VoidReason.UnreadableAccount)]),
      "VoidReasonNotForTeam",
    );
    expectError(await send(w, [await potVoidIx(w.team, o.pot, 6)]), "BadInstructionData");
    expectError(await send(w, [await potVoidIx(w.creator, o.pot, P.VoidReason.TeamHouseFailure)]), "NotTeamMember");
    const note = new Uint8Array(32).fill(3);
    const sent = expectOk(await send(w, [await potVoidIx(w.team, o.pot, P.VoidReason.TeamHouseFailure, note)]));
    expect(sent.events.map((e) => e.name)).toEqual(["PotVoided"]);
    const pot = readPot(w, o.pot);
    expect([pot.status, pot.void_reason, pot.final_at]).toEqual([
      P.Status.InReview,
      P.VoidReason.TeamHouseFailure,
      now(w.client),
    ]);
    expect(pot.void_note_hash).toEqual(note);
    // The Cake's own result is written once (I24).
    expect(readCake(w, o.cake).void_reason).toBe(P.VoidReason.StaleFeed);
    for (const again of [
      await potVoidIx(w.team, o.pot, P.VoidReason.MissedWindow),
      await potConfirmIx(w.team, o.pot),
      await potContestIx(w.team, o.pot, 1),
    ]) {
      expectError(await send(w, [again]), "PotAlreadyFinal");
    }
  });

  test("a decided result is confirmed, never voided, by a team key; the admin's void is stage 2's alone", async () => {
    const { w, o } = await decided();
    expectError(await send(w, [await potVoidIx(w.team, o.pot, P.VoidReason.TeamHouseFailure)]), "TeamVoidNotAutomatic");
    expectError(await send(w, [await potDecideIx(w.admin, o.pot, P.ContestDecision.Confirm)]), "NotContested");
    expectError(await send(w, [await potConfirmIx(w.creator, o.pot)]), "NotTeamMember");
    expectError(await send(w, [await potConfirmIx(w.admin, o.pot)]), "NotTeamMember");
    const sent = expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));
    expect(sent.events.map((e) => [e.name, e.data.signer])).toEqual([["PotConfirmed", w.team.address]]);
    expect(readPot(w, o.pot).status).toBe(P.Status.InReview);
  });

  test("the window closes at its last second: no confirm, void or contest after it, and none before the result", async () => {
    const { w, o } = await staleVoid();
    const ends = readPot(w, o.pot).review_ends_at as bigint;
    setTime(w.client, ends);
    expectError(await send(w, [await potConfirmIx(w.team, o.pot)]), "OutsideReviewWindow");
    expectError(await send(w, [await potVoidIx(w.team, o.pot, P.VoidReason.MissedWindow)]), "OutsideReviewWindow");
    expectError(await send(w, [await potContestIx(w.team, o.pot, 1)]), "ContestOutsideReview");
    setTime(w.client, ends - 1n);
    expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));

    later(w, 0n);
    const open = await openPot(w, ask(w, { orderDesc: 1 }));
    expectOk(open.sent);
    expectError(await send(w, [await potConfirmIx(w.team, open.pot)]), "TeamKeyOutsideReview");
    expectError(await send(w, [await potVoidIx(w.team, open.pot, P.VoidReason.MissedWindow)]), "TeamKeyOutsideReview");
    expectError(await send(w, [await potContestIx(w.team, open.pot, 1)]), "TeamKeyOutsideReview");
  });

  test("a team key acts on no house pot it opened: confirm, void and both contest stages (6250)", async () => {
    const { w, o } = await decided("house");
    expect(readPot(w, o.pot).creator).toBe(w.team.address);
    for (const own of [
      await potConfirmIx(w.team, o.pot),
      await potVoidIx(w.team, o.pot, P.VoidReason.TeamHouseFailure),
      await potContestIx(w.team, o.pot, 1),
      await potContestIx(w.team, o.pot, 2),
    ]) {
      expectError(await send(w, [own]), "TeamActOnOwnCampaign");
    }
  });
});
