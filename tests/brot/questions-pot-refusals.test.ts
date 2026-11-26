/**
 * Purpose: the named refusals of the pot's settlement that the lane's other suites never took through the binary
 *          (Sprint 50's fix round, item 8; the coordinator's M5 and the differential audit's M3): a Cake that is not the
 *          pot's at the tally, the finalize and the close (`CakeMismatch`), an entry settled before its joins are
 *          tallied (`NotTallied`, the one guard that keeps a `PotEntry` from closing before its joins), and a Pot whose
 *          books are not what it booked in (`InvariantViolated`). The tally's empty and long page, `TallyNotReady`,
 *          `SponsorPrizesOpen` and `CreatorShareNotDue` are in `questions-pot-review-diff*.test.ts` and `-origins`.
 *          Each in SOL and in USDC. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  50 (the fix round)
 */
import { describe, test } from "bun:test";

import { patchAccount } from "./questions-pot-records";
import { ready } from "./questions-pot-ready";
import { readPot, readPotEntry } from "./questions-pot-kit";
import {
  collectFeeIx,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { expectError, expectOk, send, setTime } from "./setup";
import { POT } from "./structs-questions";

const BACKSTOP = 2_592_000n;

for (const usdc of [false, true]) {
  describe(`the pot's refusals through the binary, ${usdc ? "USDC" : "SOL"}`, () => {
    test("another account in the Cake slot of the tally, the finalize and the close is CakeMismatch", async () => {
      const r = await ready(usdc, "final");
      const wrong = { ...r.at, cake: r.at.vault };
      const [first] = r.entries;
      expectError(await send(r.w, [await potTallyIx(wrong, first!.entry, first!.baker, 0, 1)]), "CakeMismatch");
      for (const e of r.entries) {
        const joins = Number(readPotEntry(r.w, e.entry).join_count);
        expectOk(await send(r.w, [await potTallyIx(r.at, e.entry, e.baker, 0, joins)]));
      }
      expectError(await send(r.w, [await potFinalizeIx(wrong)]), "CakeMismatch");
      expectOk(await send(r.w, [await potFinalizeIx(r.at)]));
      for (const e of r.entries) expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, e.baker, e.answer)]));
      expectOk(await send(r.w, [await collectFeeIx(r.w, r.at)]));
      const pot = readPot(r.w, r.at.pot);
      expectOk(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]));
      expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]));
      expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
      expectError(await send(r.w, [await potCloseIx(r.w, wrong, pot.payer)]), "CakeMismatch");
      expectOk(await send(r.w, [await potCloseIx(r.w, r.at, pot.payer)]));
    });

    test("an entry whose joins nobody tallied is not settled: a finalize by the backstop needs no tally, the payment does", async () => {
      const r = await ready(usdc, "final");
      const finalAt = readPot(r.w, r.at.pot).final_at as bigint;
      setTime(r.w.client, finalAt + BACKSTOP);
      expectOk(await send(r.w, [await potFinalizeIx(r.at)]));
      const [first] = r.entries;
      expectError(await send(r.w, [await settleEntryIx(r.w, r.at, first!.baker, first!.answer)]), "NotTallied");
    });

    test("a Pot whose books are not what it booked in is not finalized", async () => {
      const r = await ready(usdc, "tallied");
      const pot = readPot(r.w, r.at.pot);
      const books = pot.books as Record<string, bigint[]>;
      patchAccount(r.w, r.at.pot, POT, {
        books: { ...books, pool: books.pool!.map((v, i) => (i === 0 ? v + 1n : v)) },
      });
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "InvariantViolated");
    });
  });
}
