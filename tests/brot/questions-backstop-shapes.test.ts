/**
 * Purpose: the 30-day backstop of the pot's finalize for every shape that exists after Sprint 51, each answer count from the
 *          least to the most (QUESTION-FORMATS-SPEC 1.0.5 section 7.2, I27; the delta red team's L1, carried from Sprint 50; fix
 *          round: red team L4, auditor L5, coordinator L6): `finalize_rules.rs` reads all eight columns of the books and
 *          `pot_cap.rs` reads `max(answer_count, 1)`, so a pot of any shape, past the limit, tallied or not, must refund every
 *          baker to the unit and close. F4 (three and four prices), F5 (3, 5, 7 and 8 ranges), F8 (two to four prices, and two and
 *          four curves), F9 (3, 5, 7 and 8 periods of a slot, an epoch's day, a curve's day), F10 (prices; ten curves in 3, 5, 7
 *          and 8 ranges) and F11; one pot of each format also in USDC. Needs the SBF build. Filter: `bun test tests/ -t
 *          "backstop shapes"`.
 * Version: 0.2.0 (fix round)
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { potConfirmIx } from "./questions-pot-flow";
import { purse } from "./questions-new-kit";
import { f11, f4, f5, f8, f8Stamps, stampBaker, type Built } from "./questions-backstop-kit";
import { f10Curves, f10Prices, f9, f9Epoch, f9Stamp } from "./questions-backstop-when";
import { ALL, ascending } from "./questions-budget-kit";
import { readPot, readPotEntry } from "./questions-pot-kit";
import {
  collectFeeIx,
  entriesOf,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
} from "./questions-pot-settle-kit";
import { expectOk, send, setTime } from "./setup";
import { USD } from "./usdc-support";

const BACKSTOP = 2_592_000n;

/** Joins a baker on the first answer and one on the last, resolves, lets the review lapse, and refunds past the limit. */
async function refunded(b: Built, tallied: boolean) {
  const { w, at, usdc } = b;
  const bakers = [await stampBaker(w, usdc), await stampBaker(w, usdc)];
  const people = bakers.map((x) => x.address);
  const unit = usdc ? 10n * USD : P.SOL;
  const before = await Promise.all(people.map((x) => purse(w, usdc, x)));
  expectOk(await b.join(bakers[0]!, 0, unit));
  expectOk(await b.join(bakers[1]!, b.answers - 1, 2n * unit));
  await b.resolve();
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const finalAt = readPot(w, at.pot).final_at as bigint;
  const entries = await entriesOf(w, at, people);
  const tally = async () => {
    for (const e of entries) {
      const count = Number(readPotEntry(w, e.entry).join_count);
      expectOk(await send(w, [await potTallyIx(at, e.entry, e.baker, 0, count)]));
    }
  };
  if (tallied) await tally();
  setTime(w.client, finalAt + BACKSTOP);
  expectOk(await send(w, [await potFinalizeIx(at)]));
  const pot = readPot(w, at.pot);
  expect([pot.settle_mode, pot.backstop, pot.void_reason]).toEqual([3, 1, P.VoidReason.MissedWindow]);
  if (!tallied) await tally();
  for (const e of entries) expectOk(await send(w, [await settleEntryIx(w, at, e.baker, e.answer)]));
  expectOk(await send(w, [await collectFeeIx(w, at)]));
  expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
  expectOk(await send(w, [await potCloseIx(w, at, pot.payer)]));
  expect(gone(w, at.pot)).toBe(true);
  expect(await Promise.all(people.map((x) => purse(w, usdc, x)))).toEqual(before);
}

const FOUR = ["WBTC", "BTC", "SOL", "ETH"] as const;
const SHAPES: [string, () => Promise<Built>][] = [
  ["F4, 3 answers", () => f4(["BTC", "SOL", "ETH"])],
  ["F4, 4 answers", () => f4(FOUR)],
  ["F4, 8 answers (the pair's limit)", () => f4(ascending(ALL).slice(0, 8))],
  ["F5, 3 answers", () => f5(3)],
  ["F5, 5 answers", () => f5(5)],
  ["F5, 7 answers", () => f5(7)],
  ["F5, 8 answers", () => f5(8)],
  ["F8 on prices, 3 answers (two subjects and none)", () => f8(["BTC", "SOL"])],
  ["F8 on prices, 4 answers (three subjects and none)", () => f8(["BTC", "SOL", "ETH"])],
  ["F8 on prices, 5 answers (four subjects and none)", () => f8(FOUR)],
  ["F8 on curves, 3 answers", () => f8Stamps(2)],
  ["F8 on curves, 5 answers", () => f8Stamps(4)],
  ["F9 on a slot, 3 answers", () => f9(3)],
  ["F9 on a slot, 5 answers", () => f9(5)],
  ["F9 on a slot, 7 answers", () => f9(7)],
  ["F9 on a slot, 8 answers", () => f9(8)],
  ["F9 on an epoch's day, 4 answers", () => f9Epoch()],
  ["F9 on a curve's day, 4 answers", () => f9Stamp()],
  ["F10 on prices, 4 answers", () => f10Prices()],
  ["F10 on curves, 3 answers", () => f10Curves(3)],
  ["F10 on curves, 5 answers", () => f10Curves(5)],
  ["F10 on curves, 7 answers", () => f10Curves(7)],
  ["F10 on curves, 8 answers", () => f10Curves(8)],
  ["F11, 6 answers", () => f11()],
  // One pot of each format in USDC.
  ["USDC F4, 4 answers", () => f4(FOUR, true)],
  ["USDC F5, 5 answers", () => f5(5, true)],
  ["USDC F8 on prices, 5 answers", () => f8(FOUR, true)],
  ["USDC F8 on curves, 3 answers", () => f8Stamps(2, true)],
  ["USDC F9 on a slot, 7 answers", () => f9(7, true)],
  ["USDC F10 on curves, 8 answers", () => f10Curves(8, true)],
  ["USDC F11, 6 answers", () => f11(true)],
];

describe("backstop shapes", () => {
  for (const [name, build] of SHAPES) {
    for (const tallied of [false, true]) {
      test(`${name}, ${tallied ? "tallied" : "untallied"}: refunded to the unit one second past the limit, and the pot closes`, async () => {
        await refunded(await build(), tallied);
      });
    }
  }
});
