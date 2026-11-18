/**
 * Purpose: P-1c's weekday window through the binary (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a kind 0 or 8 campaign
 *          on gold opens only when its opening and its deadline both fall Monday to Friday inside [00:00, 20:00) UTC;
 *          outside, at either edge, at night or on a Saturday, each of the three openings refuses it with
 *          `OutsideMarketWindow` and writes nothing; a crypto feed opens on a Saturday night. (The equities window has
 *          no devnet feed: `programs/brot-markets/tests/feeds_hours.rs` tests it on the host.) Needs the SBF build.
 *          Filter: `bun test tests/ -t "P-1c's window"`.
 * Version: 0.1.0
 * Sprint:  45 (P-1c)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { BTC_PRICE, openPriceCampaign } from "./flows";
import { tryCreditOpen, tryHouseOpen, type RolesWorld } from "./free-openings";
import type * as I from "./instructions";
import { clockAt, p1World, utc, version, XAU_FEED_ID } from "./p1-support";
import * as P from "./program";
import { expectError, expectOk, type Sent } from "./setup";

type Opened = { sent: Sent; campaign: Address };

/** The opening `how` at `opens` (UTC), on gold unless `feedId` says otherwise, due at `deadline`. */
async function openAt(
  w: RolesWorld,
  how: "paid" | "credit" | "house",
  opens: bigint,
  deadline: bigint,
  over: Partial<I.OpenArgs> = {},
): Promise<Opened> {
  await clockAt(w, opens);
  const kind = over.kind ?? P.ReaderKind.PriceTouch;
  const args = {
    feedId: XAU_FEED_ID,
    deadlineAt: deadline,
    expectedParamsVersion: await version(w),
    ...(kind === P.ReaderKind.PriceAtClose ? { target: BTC_PRICE } : {}),
    ...over,
  };
  if (how === "paid") return openPriceCampaign(w, w.creator, args);
  if (how === "credit") return tryCreditOpen(w, w.kol, args);
  return tryHouseOpen(w, w.opener, args);
}

/** Refused with `OutsideMarketWindow`, and no campaign written. */
function refused(w: RolesWorld, opened: Opened) {
  expectError(opened.sent, "OutsideMarketWindow");
  expect(w.client.svm.getAccount(opened.campaign).exists).toBe(false);
}

describe("P-1c's window at the openings", () => {
  for (const kind of [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose]) {
    test(`kind ${kind}, paid: gold on both sides of every edge, at night and on a Saturday`, async () => {
      const w = await p1World("unset");
      const open = (opens: bigint, deadline: bigint) => openAt(w, "paid", opens, deadline, { kind });
      // Inside at both ends: Monday 00:00:00 to Friday 19:59:59.
      expectOk((await open(utc(0, 0), utc(4, 19, 59, 59))).sent);
      // The opening's edges: Sunday 23:59:59 out; Tuesday 19:59:59 in, 20:00:00 out.
      refused(w, await open(utc(-1, 23, 59, 59), utc(1, 12)));
      expectOk((await open(utc(1, 19, 59, 59), utc(2, 12))).sent);
      refused(w, await open(utc(1, 20), utc(2, 12, 30)));
      // The deadline's edges: Wednesday 19:59:59 in, 20:00:00 out; Thursday 00:00:00 in.
      expectOk((await open(utc(1, 12), utc(2, 19, 59, 59))).sent);
      refused(w, await open(utc(1, 12, 5), utc(2, 20)));
      expectOk((await open(utc(1, 12, 10), utc(3, 0))).sent);
      // At night (Tuesday 22:00) and on a Saturday, at either end.
      refused(w, await open(utc(1, 22), utc(2, 13)));
      refused(w, await open(utc(1, 13), utc(1, 22)));
      refused(w, await open(utc(5, 12), utc(7, 12)));
      refused(w, await open(utc(4, 12), utc(5, 12)));
    });
  }

  test("credit and house: gold refused on a Saturday and opened inside its window", async () => {
    const w = await p1World(1);
    for (const how of ["credit", "house"] as const) {
      for (const kind of [P.ReaderKind.PriceTouch, P.ReaderKind.PriceAtClose]) {
        refused(w, await openAt(w, how, utc(5, 10), utc(7, 10), { kind }));
        refused(w, await openAt(w, how, utc(4, 10), utc(5, 10), { kind }));
        const day = how === "credit" ? 1 : 2;
        expectOk((await openAt(w, how, utc(0, 10), utc(day, 10 + kind), { kind })).sent);
      }
    }
  });

  test("a crypto feed opens and ends on a Saturday night, at each opening", async () => {
    const w = await p1World(1);
    const btc = { feedId: P.BTC_USD_FEED_ID };
    expectOk((await openAt(w, "paid", utc(5, 23), utc(6, 23), btc)).sent);
    expectOk((await openAt(w, "credit", utc(5, 23, 1), utc(6, 23, 30), btc)).sent);
    expectOk((await openAt(w, "house", utc(5, 23, 2), utc(7, 1), btc)).sent);
  });
});
