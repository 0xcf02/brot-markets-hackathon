/**
 * Purpose: a pot's Cake at its own seed and the demonstration flag (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 and 7.9;
 *          Sprint 49's fix round, ORCH 2026-11-25, red team M1 and coordinator M2 and M5), through the binary in
 *          LiteSVM: a pot's Cake lies at `["pot_cake", pot]`, so a kind 19 `cake_create`, which takes any address as its
 *          campaign, cannot squat it and the pot still opens; a pot's Cake copied to the kind 19 seed is no Cake of
 *          that pot; and a house pot is a demonstration (the Cake's flag) only when it names an operator key, while its
 *          joins refuse the house's own keys either way. Needs the SBF build. Filter: `bun test tests/ -t "pot cake"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeReleaseIx, cakeResolveIx, later } from "./questions-cake-flow";
import { cakeCreateIx, Format, Source } from "./questions-cake-kit";
import { patchCake, readCake } from "./questions-cake-read";
import { joinPot } from "./questions-pot-flow";
import { ask, openPot, potAddresses, potWorld, readPot } from "./questions-pot-kit";
import { anyAddress } from "./resolve-support";
import { accountData, balance, expectError, expectOk, fundedWallet, now, send } from "./setup";

describe("pot cake", () => {
  test("a kind 19 Cake created at the pot's address no longer blocks its opening: the pot's Cake has its own seed", async () => {
    const w = await potWorld();
    const a = ask(w);
    const at = await potAddresses(a, now(w.client));
    const attacker = await fundedWallet(w);
    const duel = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" as const },
        { source: Source.PythPrice, group: 1, feed: "ETH" as const },
      ],
      deadlineAt: a.deadlineAt,
    };
    // `cake_create` takes any address as its "campaign": here the pot's future address.
    const squat = await P.cakePda(at.pot);
    expect(at.cake).not.toBe(squat);
    expect(at.cake).toBe(await P.potCakePda(at.pot));
    expectOk(await send(w, [await cakeCreateIx(attacker, at.pot, duel)]));
    expect(readCake(w, squat).owner_tag).toBe(2);
    // The honest opening goes through, on both paths, and the pot's Cake is the pot's.
    expectOk((await openPot(w, a, "paid", { at })).sent);
    const cake = readCake(w, at.cake);
    expect([cake.tag, cake.owner_tag, cake.owner]).toEqual([14, 15, at.pot]);
    expect(readPot(w, at.pot).cake).toBe(at.cake);
    // Another question, opened by the house, is as free of it.
    const other = ask(w, { orderDesc: 1 });
    const there = await potAddresses(other, now(w.client));
    expectOk(await send(w, [await cakeCreateIx(attacker, there.pot, { ...duel, deadlineAt: other.deadlineAt })]));
    expectOk((await openPot(w, other, "house", { at: there })).sent);
    // The squatting Cake is the attacker's still, and a release of it returns its rent.
    later(w, 0n);
    const before = balance(w, attacker.address);
    expectOk(await send(w, [cakeReleaseIx(squat, at.pot, attacker.address)]));
    expect(balance(w, attacker.address) > before).toBe(true);
    expect(readCake(w, at.cake).owner_tag).toBe(15);
  });

  test("a pot's Cake copied to the kind 19 seed is no Cake of the pot: the family decides the seed", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    const copy = await P.cakePda(o.pot);
    const original = w.client.svm.getAccount(o.cake);
    if (!original.exists) throw new Error("no Cake");
    w.client.svm.setAccount({
      address: copy,
      data: new Uint8Array(accountData(w, o.cake)),
      executable: false,
      lamports: original.lamports,
      programAddress: P.PROGRAM_ID,
      space: BigInt(original.data.length),
    });
    // A Cake that says it belongs to a pot is found at the pot's seed only.
    expectError(await send(w, [cakeRecordIx(copy, o.pot, 0, 0b111, [])]), "PdaMismatch");
  });

  test("a house pot is a demonstration only when it names an operator key; its joins refuse the house's keys either way", async () => {
    const w = await potWorld();
    const plain = await openPot(w, ask(w), "house");
    expectOk(plain.sent);
    expect([readPot(w, plain.pot).flags & 1, readCake(w, plain.cake).flags & 1]).toEqual([1, 0]);
    for (const who of [w.opener, w.team, w.admin])
      expectError(await joinPot(w, who, plain, 0, P.SOL), "OperatorCannotJoin");
    const operator = await fundedWallet(w);
    const shown = await openPot(
      w,
      ask(w, { orderDesc: 1, operators: [operator.address, P.SYSTEM_PROGRAM_ID] }),
      "house",
    );
    expectOk(shown.sent);
    expect([readPot(w, shown.pot).flags & 1, readCake(w, shown.cake).flags & 1]).toEqual([1, 1]);
    expectError(await joinPot(w, operator, shown, 0, P.SOL), "OperatorCannotJoin");
    // A wallet's pot carries neither.
    const paid = await openPot(w, ask(w, { deadlineAt: ask(w).deadlineAt + 300n }));
    expectOk(paid.sent);
    expect([readPot(w, paid.pot).flags & 1, readCake(w, paid.cake).flags & 1]).toEqual([0, 0]);
  });

  test("a Cake of an owner family that is neither a pot's nor a campaign's is CakeMismatch, on a record and on a resolution", async () => {
    const w = await potWorld();
    const campaign = await anyAddress();
    const duel = {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" as const },
        { source: Source.PythPrice, group: 1, feed: "ETH" as const },
      ],
      deadlineAt: ask(w).deadlineAt,
    };
    expectOk(await send(w, [await cakeCreateIx(await fundedWallet(w), campaign, duel)]));
    const cake = await P.cakePda(campaign);
    patchCake(w, cake, { owner_tag: 7 });
    expectError(await send(w, [cakeRecordIx(cake, campaign, 0, 0b11, [])]), "CakeMismatch");
    expectError(await send(w, [cakeResolveIx(cake, campaign)]), "CakeMismatch");
  });
});
