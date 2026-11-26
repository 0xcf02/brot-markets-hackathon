/**
 * Purpose: the orchestrator's addenda to Sprint 50's fix round, through the binary in LiteSVM: the 30-day backstop comes
 *          before the refusal of a pot this build does not decide (item 15: a guess pot has no answers to read, its
 *          `answer_count` is 0, and a pot past the backstop can always be refunded, I27), and `PayoutReserved` is
 *          idempotent (item 14: see questions-pot-review-rt.test.ts's G2, where a second settlement of the reserved share
 *          leaves the Pot's bytes as they were). Needs the SBF build. Filter: `bun test tests/ -t "addenda"`.
 * Version: 0.1.0
 * Sprint:  50 (the fix round, addenda 14 and 15)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import { entryOf, joinPot, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { patchAccount } from "./questions-pot-records";
import {
  collectFeeIx,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
} from "./questions-pot-settle-kit";
import { balance, expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { POT } from "./structs-questions";

const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];
const BACKSTOP = 2_592_000n;

describe("addenda: the backstop before InstructionNotBuilt (item 15)", () => {
  test("a pot with no answers to read is refused by the normal finalize and refunded past the backstop", async () => {
    const w = await potWorld();
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, TO)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    // The state a guess pot (Sprint 52) is in: no answer to read.
    patchAccount(w, at.pot, POT, { answer_count: 0 });
    expectError(await send(w, [await potFinalizeIx(at)]), "InstructionNotBuilt");
    const finalAt = readPot(w, at.pot).final_at as bigint;
    setTime(w.client, finalAt + BACKSTOP - 1n);
    expectError(await send(w, [await potFinalizeIx(at)]), "InstructionNotBuilt");
    setTime(w.client, finalAt + BACKSTOP);
    expectOk(await send(w, [await potFinalizeIx(at)]));
    const pot = readPot(w, at.pot);
    expect([pot.status, pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([
      P.Status.Settled,
      3,
      1,
      P.VoidReason.MissedWindow,
    ]);
    // Refunded to the unit: the opening fee returns to its payer (a house failure), nothing is kept, the pot closes.
    expectOk(await send(w, [await collectFeeIx(w, at)]));
    expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
    expectOk(await send(w, [await potCloseIx(w, at, pot.creator)]));
    expect(gone(w, at.pot)).toBe(true);
  });
});

describe("addenda: the backstop reads every column (item 15, a pot with entries)", () => {
  test("a pot with no answers to read that holds one 1 SOL entry is refunded to the unit one second past the limit", async () => {
    const w = await potWorld();
    const baker = await fundedWallet(w, 1_000n);
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    expectOk((await recordAll(w, at, 0, FROM)).sent);
    const before = balance(w, baker.address);
    expectOk(await joinPot(w, baker, at, 0, 10n ** 9n));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk((await recordAll(w, at, 1, TO)).sent);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    // The state a guess pot (Sprint 52) is in: no answer to read, its one book in column 0.
    patchAccount(w, at.pot, POT, { answer_count: 0 });
    const finalAt = readPot(w, at.pot).final_at as bigint;
    setTime(w.client, finalAt + BACKSTOP - 1n);
    // Before the limit the join is untallied: the normal path wants the tally first.
    expectError(await send(w, [await potFinalizeIx(at)]), "NotTallied");
    setTime(w.client, finalAt + BACKSTOP);
    expectOk(await send(w, [await potFinalizeIx(at)]));
    const pot = readPot(w, at.pot);
    expect([pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
    // The entry is paid to the unit, the opening and everything else back, and the pot closes: the baker holds what it held.
    const { entry } = await entryOf(w, at.pot, baker.address, 0);
    expectOk(await send(w, [await potTallyIx(at, entry, baker.address, 0, 1)]));
    expectOk(await send(w, [await settleEntryIx(w, at, baker.address, 0)]));
    expectOk(await send(w, [await collectFeeIx(w, at)]));
    expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
    expectOk(await send(w, [await potCloseIx(w, at, pot.payer)]));
    expect(gone(w, at.pot)).toBe(true);
    expect(balance(w, baker.address)).toBe(before);
  });
});
