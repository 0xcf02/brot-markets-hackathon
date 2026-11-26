/**
 * Purpose: every refusal of the pot's tally, snapshot, payments and close, each with its own error (QUESTION-FORMATS-SPEC
 *          1.0.5 section 5.1; the sprint's "every check with its own error, its negative test and its X0.9 row"), on a
 *          pot at the stage the refusal needs, through the binary in LiteSVM, in SOL and in USDC. Needs the SBF build.
 *          Filter: `bun test tests/ -t "pot checks"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, test } from "bun:test";

import { withSlot } from "./instructions";
import { patchAccount } from "./questions-pot-flow";
import { POT_ENTRY } from "./structs-questions";
import { later } from "./questions-cake-flow";
import { readPot } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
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
import { expectError, expectOk, send } from "./setup";

for (const usdc of [false, true]) {
  const name = usdc ? "USDC" : "SOL";
  describe(`pot checks, ${name}`, () => {
    test("the tally waits for a pot in review with its Cake resolved, and for an entry not yet tallied", async () => {
      const r = await ready(usdc, "final");
      const [mine] = r.entries;
      expectOk(await send(r.w, [await potTallyIx(r.at, mine!.entry, mine!.baker, 0, 1)]));
      expectError(await send(r.w, [await potTallyIx(r.at, mine!.entry, mine!.baker, 0, 1)]), "EntryAlreadyTallied");
      // Another entry's join in this entry's slot is no join at this address.
      const other = r.entries[2]!;
      const wrong = await potTallyIx(r.at, other.entry, mine!.baker, 0, 1);
      expectError(await send(r.w, [wrong]), "PdaMismatch");
    });
    test("the snapshot waits for the question to be final, for every join, and runs once", async () => {
      const r = await ready(usdc, "review");
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "PotNotFinal");
      later(r.w, 12n * 3_600n + 1n);
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "NotTallied");
      for (const e of r.entries) expectOk(await send(r.w, [await potTallyIx(r.at, e.entry, e.baker, 0, 1)]));
      expectOk(await send(r.w, [await potFinalizeIx(r.at)]));
      expectError(await send(r.w, [await potFinalizeIx(r.at)]), "CampaignNotInReview");
    });
    test("an entry is paid once, to its baker, after the snapshot", async () => {
      const early = await ready(usdc, "tallied");
      const e = early.entries[0]!;
      expectError(await send(early.w, [await settleEntryIx(early.w, early.at, e.baker, e.answer)]), "NotFinalized");
      const r = await ready(usdc, "finalized");
      const [a, b] = [r.entries[0]!, r.entries[2]!];
      // a's entry with another baker in the baker's slot.
      const wrong = withSlot(await settleEntryIx(r.w, r.at, a.baker, a.answer), 3, { address: b.baker });
      expectError(await send(r.w, [wrong]), "WrongBaker");
      // An entry that names another pot is not this pot's.
      patchAccount(r.w, a.entry, POT_ENTRY, { pot: b.baker });
      expectError(await send(r.w, [await settleEntryIx(r.w, r.at, a.baker, a.answer)]), "EntryNotOnCampaign");
      patchAccount(r.w, a.entry, POT_ENTRY, { pot: r.at.pot });
      expectOk(await send(r.w, [await settleEntryIx(r.w, r.at, a.baker, a.answer)]));
      expectError(await send(r.w, [await settleEntryIx(r.w, r.at, a.baker, a.answer)]), "AlreadySettled");
    });
    test("the fee waits for every entry and is collected once", async () => {
      const r = await ready(usdc, "finalized");
      expectError(await send(r.w, [await collectFeeIx(r.w, r.at)]), "CampaignNotSettled");
      const done = await ready(usdc, "fee");
      expectError(await send(done.w, [await collectFeeIx(done.w, done.at)]), "FeeAlreadyCollected");
      const early = await ready(usdc, "tallied");
      expectError(await send(early.w, [await collectFeeIx(early.w, early.at)]), "NotFinalized");
    });
    test("the creator's share is the creator's, once; a prize is returned once, to who opened", async () => {
      const r = await ready(usdc, "fee");
      const pot = readPot(r.w, r.at.pot);
      expectError(await send(r.w, [await shareIx(r.w, r.at, r.b0.address)]), "WrongCreator");
      expectOk(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]));
      expectError(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]), "AlreadySettled");
      expectError(await send(r.w, [await prizeIx(r.w, r.at, r.b0.address)]), "WrongCreator");
      expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]));
      expectError(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]), "PrizeAlreadySettled");
    });
    test("a prize is settled by its holder's key, once; a stranger holds none", async () => {
      const r = await ready(usdc, "fee");
      expectError(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.b0.address)]), "SponsorNotInPot");
      expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
      expectError(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]), "SponsorPrizeAlreadySettled");
    });
    test("the close waits for everything, pays the stored payer and runs once", async () => {
      const r = await ready(usdc, "fee");
      const pot = readPot(r.w, r.at.pot);
      expectError(await send(r.w, [await potCloseIx(r.w, r.at, pot.creator)]), "CampaignNotSettled");
      expectOk(await send(r.w, [await shareIx(r.w, r.at, pot.creator)]));
      expectOk(await send(r.w, [await prizeIx(r.w, r.at, pot.creator)]));
      expectError(await send(r.w, [await potCloseIx(r.w, r.at, pot.creator)]), "SponsorPrizesOpen");
      expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
      expectError(await send(r.w, [await potCloseIx(r.w, r.at, r.b0.address)]), "RentPayerNotStored");
      const close = await potCloseIx(r.w, r.at, pot.creator);
      expectOk(await send(r.w, [close]));
      expectError(await send(r.w, [close]), "AlreadyClosed");
    });
  });
}
