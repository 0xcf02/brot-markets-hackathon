/**
 * Purpose: the settlement's refusals that need a state of their own (QUESTION-FORMATS-SPEC 1.0.5 section 5.1; Sprint 50's
 *          X0.9 rows): a read-only join slot and a pot not yet in review at the tally, books that are not what the pot
 *          booked in at the snapshot, an entry nobody tallied after the backstop, and a share nobody is owed. Needs the
 *          SBF build. Filter: `bun test tests/ -t "pot settlement refusals"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { AccountRole } from "@solana/kit";
import { describe, test } from "bun:test";

import { withSlot } from "./instructions";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { joinPot, patchAccount, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import {
  entriesOf,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  collectFeeIx,
} from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { POT } from "./structs-questions";

describe("pot settlement refusals", () => {
  test("the tally refuses a read-only join slot and a pot not yet in review", async () => {
    const r = await ready(false, "final");
    const e = r.entries[0]!;
    const readOnly = withSlot(await potTallyIx(r.at, e.entry, e.baker, 0, 1), 6, { role: AccountRole.READONLY });
    expectError(await send(r.w, [readOnly]), "NotWritable");
    // A pot still open takes no tally.
    const w = await potWorld();
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    const baker = await fundedWallet(w, 100n);
    expectOk(await joinPot(w, baker, at, 1, 1_000_000_000n));
    const [mine] = await entriesOf(w, at, [baker.address]);
    expectError(await send(w, [await potTallyIx(at, mine!.entry, mine!.baker, 0, 1)]), "TallyNotReady");
  });

  test("the snapshot refuses a pot whose books are not what it booked in", async () => {
    const r = await ready(false, "tallied");
    const pot = readPot(r.w, r.at.pot);
    patchAccount(r.w, r.at.pot, POT, {
      snapshot: { ...pot.snapshot, booked_in: (pot.snapshot.booked_in as bigint) + 1n },
    });
    expectError(await send(r.w, [await potFinalizeIx(r.at)]), "InvariantViolated");
  });

  test("an entry nobody tallied is refused until its joins are", async () => {
    const r = await ready(false, "final");
    later(r.w, 30n * 86_400n + 1n);
    expectOk(await send(r.w, [await potFinalizeIx(r.at)]));
    const e = r.entries[0]!;
    expectError(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]), "NotTallied");
    expectOk(await send(r.w, [await potTallyIx(r.at, e.entry, e.baker, 0, 1)]));
    expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
  });

  test("no share is due to the creator of a pot with one answer holding the money", async () => {
    const w = await potWorld();
    const at = await openPot(w, ask(w));
    expectOk(at.sent);
    const from = [60_000n * E8, 100n * E8, 3_000n * E8];
    expectOk((await recordAll(w, at, 0, from)).sent);
    const baker = await fundedWallet(w, 100n);
    expectOk(await joinPot(w, baker, at, 1, 1_000_000_000n));
    setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
    expectOk(
      (await recordAll(w, at, 1, [(from[0]! * 98n) / 100n, (from[1]! * 110n) / 100n, (from[2]! * 98n) / 100n])).sent,
    );
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const [mine] = await entriesOf(w, at, [baker.address]);
    expectOk(await send(w, [await potTallyIx(at, mine!.entry, mine!.baker, 0, 1)]));
    expectOk(await send(w, [await potFinalizeIx(at)]));
    expectOk(await send(w, [await settleEntryIx(w, at, baker.address, 1)]));
    expectOk(await send(w, [await collectFeeIx(w, at)]));
    const creator = readPot(w, at.pot).creator;
    expectError(await send(w, [await shareIx(w, at, creator)]), "CreatorShareNotDue");
    expectOk(await send(w, [await prizeIx(w, at, creator)]));
  });
});
