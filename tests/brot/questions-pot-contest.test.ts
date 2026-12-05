/**
 * Purpose: both stages of a pot's contest (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.8 and 13; Q-15: one contest for
 *          the whole question), through the binary in LiteSVM. Stage 1, `pot_reread`: a page of K8's proofs per call
 *          from the cursor the Pot keeps; the same records end the question only after stage 1's 24 hours; another
 *          price, an empty page or a stage 1 that lapses unfinished opens stage 2; a proof the program refuses refuses
 *          the page. Stage 2, `admin_pot_decide`: the admin confirms or voids the whole question, never another
 *          winner, and never relabels a house failure (6377). Needs the SBF build. Filter:
 *          `bun test tests/ -t "pot contest"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as P from "./program";
import { cakeResolveIx, later, postPrice } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import {
  booksEqualVault,
  joinPot,
  potConfirmIx,
  potContestIx,
  potDecideIx,
  potRereadIx,
  potVoidIx,
  recordAll,
  resolvePot,
} from "./questions-pot-flow";
import { contested, FROM, reread, stage, STAGE1, STAGE2, TO } from "./questions-pot-contested";
import { ask, E8, FIXTURE, openPot, potWorld, readPot } from "./questions-pot-kit";
import { expectError, expectOk, fundedWallet, now, send, setTime, type World } from "./setup";
import type { UsdcWorld } from "./usdc-support";

describe("pot contest", () => {
  test("stage 1 in pages: the cursor moves, the last page waits for the 24 hours, then the question is final", async () => {
    const { w, o, proofs, endsAt } = await contested();
    expect(stage(w, o)).toEqual([P.Status.Contested, 1, 0, 0, 0n]);
    expect(readPot(w, o.pot).contested_by).toBe(w.team.address);
    // A full page before stage 1's deadline: nothing written.
    expectError(await reread(w, o, proofs), "RereadBeforeTimelock");
    expect(stage(w, o)).toEqual([P.Status.Contested, 1, 0, 0, 0n]);
    // Two pages of two records each move the cursor.
    for (const [from, page] of [
      [0, proofs.slice(0, 2)],
      [2, proofs.slice(2, 4)],
    ] as const) {
      const sent = expectOk(await reread(w, o, [...page]));
      expect(sent.events.map((e) => [e.name, e.data.from, e.data.count, e.data.agreed, e.data.done])).toEqual([
        ["PotReread", from, 2, true, false],
      ]);
    }
    expect(stage(w, o)).toEqual([P.Status.Contested, 1, 4, 0, 0n]);
    // The last page before the deadline waits; a page in the wrong order is another price.
    expectError(await reread(w, o, proofs.slice(4)), "RereadBeforeTimelock");
    setTime(w.client, endsAt);
    const done = expectOk(await reread(w, o, proofs.slice(4)));
    expect(done.events.map((e) => [e.data.from, e.data.count, e.data.agreed, e.data.done])).toEqual([
      [4, 2, true, true],
    ]);
    expect(stage(w, o)).toEqual([P.Status.Contested, 1, 6, 1, endsAt]);
    expect(booksEqualVault(w, o)).toBe(true);
    for (const again of [
      await potRereadIx(o, []),
      await potContestIx(w.team, o.pot, 2),
      await potDecideIx(w.admin, o.pot, P.ContestDecision.Confirm),
    ]) {
      const refused = await send(w, [again]);
      expect(refused.ok).toBe(false);
    }
    expectError(await reread(w, o, []), "PotAlreadyFinal");
  });

  test("one transaction re-proves all six records after the deadline, in USDC too", async () => {
    for (const usdc of [false, true]) {
      const { w, o, proofs, endsAt } = await contested(usdc);
      setTime(w.client, endsAt + 5n);
      const sent = expectOk(await reread(w, o, proofs));
      expect(stage(w, o)).toEqual([P.Status.Contested, 1, 6, 1, endsAt + 5n]);
      expect(sent.computeUnits < 1_200_000n).toBe(true);
    }
  });

  test("another price, an empty page and an unfinished stage 1 each open stage 2 for the admin", async () => {
    // A proof of the same feed at the same moment with another price.
    const a = await contested();
    const cake = readCake(a.w, a.o.cake);
    const wrong = await postPrice(a.w, FIXTURE.BTC, {
      price: FROM[0]! + 1n,
      publishTime: (cake.content.opens_at as bigint) + 2n,
      prev: (cake.content.opens_at as bigint) - 1n,
    });
    const at = now(a.w.client);
    const sent = expectOk(await reread(a.w, a.o, [wrong]));
    expect(sent.events.map((e) => [e.data.agreed, e.data.contest_stage, e.data.stage_ends_at])).toEqual([
      [false, 2, at + STAGE2],
    ]);
    expect(stage(a.w, a.o)).toEqual([P.Status.Contested, 2, 0, 2, 0n]);
    expectError(await reread(a.w, a.o, a.proofs), "WrongContestStage");

    // An empty page while records remain: whoever cannot have every proof sends it to the admin.
    const b = await contested();
    expectOk(await reread(b.w, b.o, []));
    expect(stage(b.w, b.o).slice(0, 4)).toEqual([P.Status.Contested, 2, 0, 2]);

    // A page that leaves records unproven after stage 1's deadline: stage 2 from that deadline, not from now.
    const c = await contested();
    setTime(c.w.client, c.endsAt + 3_600n);
    expectOk(await reread(c.w, c.o, c.proofs.slice(0, 2)));
    expect(stage(c.w, c.o).slice(0, 4)).toEqual([P.Status.Contested, 2, 2, 2]);
    expect(readPot(c.w, c.o.pot).contest_stage_ends_at).toBe(c.endsAt + STAGE2);
  });

  test("a proof the program refuses refuses the page, and so does a page sent before any contest", async () => {
    const { w, o, proofs } = await contested();
    // The first record is BTC's baseline: SOL's proof there is another feed's.
    expectError(await reread(w, o, [proofs[2]!]), "PriceWrongFeed");
    // BTC's measure proof where its baseline goes is not the first update at the opening.
    expectError(await reread(w, o, [proofs[1]!]), "RecordProofNotFirst");
    expect(stage(w, o)).toEqual([P.Status.Contested, 1, 0, 0, 0n]);

    later(w, 0n);
    const fresh = await openPot(w, ask(w, { orderDesc: 1 }));
    expectOk(fresh.sent);
    expectError(await reread(w, fresh, []), "NotContested");
    expectError(await send(w, [await potRereadIx({ ...o, cake: fresh.cake }, proofs)]), "CakeMismatch");
  });

  test("a page sent after stage 1 has lapsed is refused: the lapse is final and final_at is not moved later", async () => {
    // Nobody re-read: the question is final by the lapse at stage 1's deadline plus stage 2's length.
    const late = await contested();
    setTime(late.w.client, late.endsAt + STAGE2);
    expectError(await reread(late.w, late.o, late.proofs), "PotAlreadyFinal");
    expectError(await reread(late.w, late.o, []), "PotAlreadyFinal");
    expect(stage(late.w, late.o)).toEqual([P.Status.Contested, 1, 0, 0, 0n]);
    // One second before it, a complete page still ends the question, and final_at is that moment.
    const early = await contested();
    setTime(early.w.client, early.endsAt + STAGE2 - 1n);
    expectOk(await reread(early.w, early.o, early.proofs));
    expect(stage(early.w, early.o)).toEqual([P.Status.Contested, 1, 6, 1, early.endsAt + STAGE2 - 1n]);
  });
});
