/**
 * Purpose: a pot's prizes and its cancel (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.1 and 7.5), through the binary in
 *          LiteSVM: `pot_add_prize` in its three sponsor places and the creator's own prize beside them, taking none
 *          (Sprint 49's fix round, ORCH 2026-11-25); `pot_creator_cancel` before any entry; a stored entry that names
 *          another pot, baker or answer; and the books against the vault after each (I25). Needs the SBF build. Filter:
 *          `bun test tests/ -t "pot prizes"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { describe, expect, test } from "bun:test";

import { readConfig } from "./flows";
import * as P from "./program";
import { later } from "./questions-cake-flow";
import { patchCake } from "./questions-cake-read";
import {
  booksEqualVault,
  entryOf,
  held,
  joinPot,
  patchAccount,
  potAddPrizeIx,
  potCancelIx,
  potJoinIx,
  recordAll,
} from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, readPotEntry } from "./questions-pot-kit";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { POT, POT_ENTRY } from "./structs-questions";

async function opened(usdc = false) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, { usdc }));
  expectOk(o.sent);
  return { w, o, min: readPot(w, o.pot).min_entry_lamports as bigint };
}

describe("pot prizes", () => {
  test("added prizes take the pot's three places; a fourth is refused", async () => {
    const { w, o } = await opened();
    const before = held(w, o);
    const sponsors = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
    expectError(await send(w, [await potAddPrizeIx(w, sponsors[0]!, o, 499n)]), "SponsorAmountOutOfRange");
    expectError(await send(w, [await potAddPrizeIx(w, w.team, o, 500n)]), "JudgeAddsNoPrize");
    expectError(await send(w, [await potAddPrizeIx(w, sponsors[0]!, o, 500n, { max: 1n })]), "SponsorAboveMaxLamports");
    expectError(
      await send(w, [await potAddPrizeIx(w, sponsors[0]!, o, 500n, { version: 999 })]),
      "CreationParamsChanged",
    );
    let paid = 0n;
    for (const [i, sponsor] of sponsors.entries()) {
      const sent = expectOk(await send(w, [await potAddPrizeIx(w, sponsor, o, 500n)]));
      const e = sent.events[0]!;
      expect([e.name, e.data.sponsor, e.data.is_creator, e.data.sponsors_taken]).toEqual([
        "PotPrizeAdded",
        sponsor.address,
        false,
        i + 1,
      ]);
      paid += (e.data.amount as bigint) + (e.data.brot_part as bigint);
      expect(booksEqualVault(w, o)).toBe(true);
    }
    expect(held(w, o) - before).toBe(paid);
    const pot = readPot(w, o.pot);
    expect(pot.sponsors.map((s: { sponsor: string }) => s.sponsor)).toEqual(sponsors.map((s) => s.address));
    // The Loaf's split of a prize: 85% to the pot, the rest held for Brot.
    expect(pot.sponsors[0].amount * 15n >= pot.sponsors[0].brot_part * 84n).toBe(true);
    expectError(await send(w, [await potAddPrizeIx(w, sponsors[0]!, o, 500n)]), "SponsorAlreadyAdded");
    expectError(await send(w, [await potAddPrizeIx(w, await fundedWallet(w, 1_000n), o, 500n)]), "TooManySponsors");
    // After the close of entries no prize is added.
    setTime(w.client, pot.entries_close_at as bigint);
    later(w, 0n);
    const late = await opened();
    setTime(late.w.client, readPot(late.w, late.o.pot).entries_close_at as bigint);
    later(late.w, 0n);
    expectError(
      await send(late.w, [await potAddPrizeIx(late.w, await fundedWallet(late.w, 1_000n), late.o, 500n)]),
      "EntriesClosed",
    );
  });

  test("the creator's own prize takes none of the three places: after three sponsors, once, books itemised", async () => {
    const { w, o } = await opened();
    const before = held(w, o);
    // The creator first: a place is still free for three sponsors after it.
    const sent = expectOk(await send(w, [await potAddPrizeIx(w, w.creator, o, 1n)]));
    const e = sent.events[0]!;
    expect([e.name, e.data.sponsor, e.data.is_creator, e.data.sponsors_taken]).toEqual([
      "PotPrizeAdded",
      w.creator.address,
      true,
      0,
    ]);
    const pot = readPot(w, o.pot);
    expect(pot.sponsors.every((s: { sponsor: string }) => s.sponsor === P.SYSTEM_PROGRAM_ID)).toBe(true);
    const parts = (e.data.amount as bigint) + (e.data.brot_part as bigint);
    expect([pot.creator_prize_lamports, pot.creator_prize_brot]).toEqual([e.data.amount, e.data.brot_part]);
    expect(held(w, o) - before).toBe(parts);
    expect(booksEqualVault(w, o)).toBe(true);
    // One prize a creator.
    expectError(await send(w, [await potAddPrizeIx(w, w.creator, o, 1n)]), "SponsorAlreadyAdded");
    // Three third parties still fit, and a creator who comes after three is not refused a place it does not take.
    const outsiders = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
    for (const [i, sponsor] of outsiders.entries()) {
      const added = expectOk(await send(w, [await potAddPrizeIx(w, sponsor, o, 500n)]));
      expect(added.events[0]!.data.sponsors_taken).toBe(i + 1);
      expect(booksEqualVault(w, o)).toBe(true);
    }
    expectError(await send(w, [await potAddPrizeIx(w, await fundedWallet(w, 1_000n), o, 500n)]), "TooManySponsors");
    const full = await opened();
    for (let i = 0; i < 3; i++)
      expectOk(await send(full.w, [await potAddPrizeIx(full.w, await fundedWallet(full.w, 1_000n), full.o, 500n)]));
    expectOk(await send(full.w, [await potAddPrizeIx(full.w, full.w.creator, full.o, 1n)]));
    const taken = readPot(full.w, full.o.pot).sponsors.filter(
      (s: { sponsor: string }) => s.sponsor !== P.SYSTEM_PROGRAM_ID,
    );
    expect(taken.length).toBe(3);
    expect(booksEqualVault(full.w, full.o)).toBe(true);
  });

  test("the creator cancels before any entry, and only then; the open count is released and the Cake takes no record", async () => {
    const { w, o } = await opened();
    const count = Number((await readConfig(w)).open_campaigns);
    expectError(await send(w, [await potCancelIx(w.kol, o.pot)]), "NotCreator");
    expectError(await send(w, [await potCancelIx(w.team, o.pot)]), "NotCreator");
    const vault = held(w, o);
    const sent = expectOk(await send(w, [await potCancelIx(w.creator, o.pot)]));
    expect(sent.events.map((e) => [e.name, e.data.origin, e.data.credit_burned, e.data.valve_released])).toEqual([
      ["PotCancelled", P.Origin.Paid, false, true],
    ]);
    const pot = readPot(w, o.pot);
    expect([pot.status, pot.settle_mode, pot.void_reason]).toEqual([
      P.Status.Settled,
      P.PotSettleMode.Refund,
      P.VoidReason.CreatorCancelled,
    ]);
    expect(Number((await readConfig(w)).open_campaigns)).toBe(count - 1);
    // Nothing moves at the cancel: the settlement returns the prize (Sprint 50).
    expect(held(w, o)).toBe(vault);
    expect(booksEqualVault(w, o)).toBe(true);
    expectError(await send(w, [await potCancelIx(w.creator, o.pot)]), "CancelAfterEntry");
    expectError(await joinPot(w, await fundedWallet(w), o, 0, P.SOL), "PotNotOpen");
    expectError((await recordAll(w, o, 0, [60_000n * E8, 100n * E8, 3_000n * E8])).sent, "PotNotOpen");

    // With an entry the creator no longer cancels; a house pot is the house's to cancel, and releases no count.
    const joined = await opened();
    expectOk(await joinPot(joined.w, await fundedWallet(joined.w), joined.o, 0, P.SOL));
    expectError(await send(joined.w, [await potCancelIx(joined.w.creator, joined.o.pot)]), "CancelAfterEntry");
    const house = await openPot(w, ask(w, { orderDesc: 1 }), "house");
    expectOk(house.sent);
    expectError(await send(w, [await potCancelIx(w.creator, house.pot)]), "NotHouseOpener");
    const cancelled = expectOk(await send(w, [await potCancelIx(w.team, house.pot)]));
    expect(cancelled.events[0]!.data.valve_released).toBe(false);
    expect(Number((await readConfig(w)).open_campaigns)).toBe(count - 1);
    expect(await potJoinIx(w, w.baker, o, 0, P.SOL)).toBeDefined();
  });

  test("a stored entry that names another pot, baker or answer, and a guess pot's join, are refused", async () => {
    const { w, o } = await opened();
    const baker = await fundedWallet(w);
    expectOk(await joinPot(w, baker, o, 1, P.SOL));
    const mine = await entryOf(w, o.pot, baker.address, 1);
    const stored = readPotEntry(w, mine.entry);
    // The address derives from the right keys, so only a rewritten entry names others: the program checks them anyway.
    for (const wrong of [{ pot: w.opener.address }, { baker: w.opener.address }, { answer: 2 }]) {
      patchAccount(w, mine.entry, POT_ENTRY, wrong);
      expectError(await joinPot(w, baker, o, 1, P.SOL), "EntryMismatch");
      patchAccount(w, mine.entry, POT_ENTRY, { pot: stored.pot, baker: stored.baker, answer: stored.answer });
    }
    expectOk(await joinPot(w, baker, o, 1, P.SOL));
    // A pot rewritten to a guess pot (answer_count 0) whose Cake holds no grid: answer 0 is the only answer, and the guess 0 is off the
    // grid of a Cake that names none (Sprint 52).
    patchAccount(w, o.pot, POT, { answer_count: 0 });
    expectError(await joinPot(w, await fundedWallet(w), o, 0, P.SOL), "GuessOffGrid");
    expectError(await joinPot(w, await fundedWallet(w), o, 1, P.SOL), "AnswerOutOfRange");
  });
});
