/**
 * Purpose: a pot taken to a named stage of its life for the settlement's refusal tests (QUESTION-FORMATS-SPEC 1.0.5
 *          section 5.1): opened, with a third party's prize and the creator's, joined by three bakers on three answers,
 *          resolved, and at the stage asked for: `review` (resolved, not final), `final` (confirmed), `tallied`,
 *          `finalized`, `entries` (every entry settled) or `fee` (the fee collected too). Each stage by the program's own
 *          instructions, so a refusal is tested on a state the program wrote. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { cakeResolveIx } from "./questions-cake-flow";
import { joinPot, potAddPrizeIx, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import {
  collectFeeIx,
  entriesOf,
  potFinalizeIx,
  potTallyIx,
  settleEntryIx,
  type Run,
} from "./questions-pot-settle-kit";
import { readPotEntry } from "./questions-pot-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

export type Stage = "review" | "final" | "tallied" | "finalized" | "entries" | "fee";
const ORDER: Stage[] = ["review", "final", "tallied", "finalized", "entries", "fee"];
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [(FROM[0]! * 98n) / 100n, (FROM[1]! * 110n) / 100n, (FROM[2]! * 98n) / 100n];

/** The pot at `stage`: SOL answer 1 rises most, so b1 (and b0 on answer 1) win; b2 lost on answer 2. */
export async function ready(usdc: boolean, stage: Stage, o: { winner?: number } = {}) {
  const w = await potWorld();
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const [b0, b1, b2, sponsor] = [await baker(), await baker(), await baker(), await baker()];
  const at = await openPot(w, ask(w, { usdc }));
  expectOk(at.sent);
  expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
  expectOk((await recordAll(w, at, 0, FROM)).sent);
  expectOk(await joinPot(w, b0, at, 0, unit));
  expectOk(await joinPot(w, b1, at, 1, 2n * unit));
  expectOk(await joinPot(w, b2, at, 2, unit));
  expectOk(await joinPot(w, b0, at, 1, unit));
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, at, 1, TO)).sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  const bakers = [b0, b1, b2].map((b) => b.address);
  const reached = (s: Stage) => ORDER.indexOf(stage) >= ORDER.indexOf(s);
  if (reached("final")) expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const entries = await entriesOf(w, at, bakers);
  if (reached("tallied")) {
    for (const e of entries) {
      const joins = Number(readPotEntry(w, e.entry).join_count);
      expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, joins)]));
    }
  }
  if (reached("finalized")) expectOk(await send(w, [await potFinalizeIx(at)]));
  if (reached("entries")) {
    for (const e of entries) expectOk(await send(w, [await settleEntryIx(w, at, e.baker, e.answer)]));
  }
  if (reached("fee")) expectOk(await send(w, [await collectFeeIx(w, at)]));
  const log: Run[] = [];
  return { w, at, b0, b1, b2, sponsor, bakers, entries, log };
}
