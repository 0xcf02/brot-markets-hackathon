/**
 * Purpose: P-1c's weekday window on the MAINNET binary (Sprint 57, A1 [FD 2026-12-04, "Trava na 57, site já"]): gold and the listed equity
 *          (`Equity.US.GLXY/USD`) open only when the opening and the deadline both fall Monday to Friday inside the class's window ([00:00, 20:00)
 *          UTC for gold, [14:30, 20:00) for the equity); outside, on a Saturday, at 20:00:00 UTC, before 14:30:00 for the equity, or with the
 *          deadline at 20:00:00, each of the paid, credit and house openings refuses it with `OutsideMarketWindow` and writes nothing; 19:59:59 on a
 *          weekday opens; a crypto feed opens and ends on a Saturday night. Kind 0 only: the mainnet build never opens kind 8. Before Sprint 57
 *          this window was behind `question-formats` and the mainnet binary opened all of these (run `9s` of the Surfpool matrix pinned it).
 *          The devnet binary's own run is p1c-window.test.ts. Needs `target/mainnet/brot_markets.so`.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 */
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import type { Address } from "@solana/kit";

import { openPriceCampaign } from "./flows";
import { grant, readCredits, rolesWorld, tryCreditOpen, tryHouseOpen, type RolesWorld } from "./free-openings";
import type * as I from "./instructions";
import { utc, version, XAU_FEED_ID } from "./p1-support";
import * as P from "./program";
import { inWorld, MAINNET_SO } from "./role-keys-kit";
import { expectError, expectOk, setPriceAccount, setTime, type Sent } from "./setup";

const GLXY_FEED_ID = P.hex("67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa");
type Opened = { sent: Sent; campaign: Address };
const FEEDS = { gold: XAU_FEED_ID, equity: GLXY_FEED_ID, crypto: P.BTC_USD_FEED_ID };

/** The clock at `t` with SOL/USD, BTC/USD, gold and the equity published 5 s before it. */
async function clockAt(w: RolesWorld, t: bigint) {
  setTime(w.client, t);
  const publishTime = t - 5n;
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime });
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { publishTime });
  for (const feedId of [XAU_FEED_ID, GLXY_FEED_ID]) {
    const account = await P.sponsoredPriceAccount(feedId);
    setPriceAccount(w.client, account, "pyth-btc-usd-devnet", { publishTime, feedId });
  }
}

async function openAt(
  w: RolesWorld,
  how: "paid" | "credit" | "house",
  feed: keyof typeof FEEDS,
  opens: bigint,
  deadline: bigint,
): Promise<Opened> {
  await clockAt(w, opens);
  const args: Partial<I.OpenArgs> = {
    feedId: FEEDS[feed],
    deadlineAt: deadline,
    expectedParamsVersion: await version(w),
  };
  if (how === "paid") return openPriceCampaign(w, w.creator, args);
  if (how === "credit") {
    // The mainnet build lets only the admin grant.
    expectOk(await grant(w, w.admin, w.kol.address, { loaf: 1, expectedRevision: await revisionOf(w) }));
    return tryCreditOpen(w, w.kol, args);
  }
  return tryHouseOpen(w, w.opener, args);
}

async function revisionOf(w: RolesWorld) {
  return Number((await readCredits(w, w.kol.address))?.revision ?? 0);
}

function refused(w: RolesWorld, opened: Opened) {
  expectError(opened.sent, "OutsideMarketWindow");
  expect(w.client.svm.getAccount(opened.campaign).exists).toBe(false);
}

describe.skipIf(!existsSync(MAINNET_SO))("P-1c's window on the mainnet binary", () => {
  test("gold, paid: both sides of every edge, at night, on a Saturday, a deadline at 20:00:00", async () => {
    const w = await inWorld("mainnet", rolesWorld);
    const open = (opens: bigint, deadline: bigint) => openAt(w, "paid", "gold", opens, deadline);
    expectOk((await open(utc(0, 0), utc(4, 19, 59, 59))).sent);
    refused(w, await open(utc(-1, 23, 59, 59), utc(1, 12)));
    expectOk((await open(utc(1, 19, 59, 59), utc(2, 12))).sent);
    refused(w, await open(utc(1, 20), utc(2, 12, 30)));
    expectOk((await open(utc(1, 12), utc(2, 19, 59, 59))).sent);
    refused(w, await open(utc(1, 12, 5), utc(2, 20)));
    expectOk((await open(utc(1, 12, 10), utc(3, 0))).sent);
    refused(w, await open(utc(1, 22), utc(2, 13)));
    refused(w, await open(utc(1, 13), utc(1, 22)));
    refused(w, await open(utc(5, 12), utc(7, 12)));
    refused(w, await open(utc(4, 12), utc(5, 12)));
  }, 120_000);

  test("the listed equity, paid: [14:30:00, 20:00:00) on weekdays, both ends", async () => {
    const w = await inWorld("mainnet", rolesWorld);
    const open = (opens: bigint, deadline: bigint) => openAt(w, "paid", "equity", opens, deadline);
    expectOk((await open(utc(0, 14, 30), utc(4, 19, 59, 59))).sent);
    refused(w, await open(utc(0, 14, 29, 59), utc(1, 15)));
    refused(w, await open(utc(0, 15), utc(1, 20)));
    expectOk((await open(utc(0, 15, 1), utc(1, 19, 59, 59))).sent);
    refused(w, await open(utc(1, 2), utc(1, 15)));
    refused(w, await open(utc(1, 15, 2), utc(2, 2)));
    refused(w, await open(utc(5, 15), utc(7, 15)));
  }, 120_000);

  test("credit and house, gold and the equity: refused on a Saturday and at 20:00:00, opened at 19:59:59 on a weekday", async () => {
    const w = await inWorld("mainnet", rolesWorld);
    for (const how of ["credit", "house"] as const) {
      for (const feed of ["gold", "equity"] as const) {
        refused(w, await openAt(w, how, feed, utc(5, 15), utc(7, 15)));
        refused(w, await openAt(w, how, feed, utc(4, 15), utc(5, 15)));
        refused(w, await openAt(w, how, feed, utc(0, 15, 5), utc(1, 20)));
        refused(w, await openAt(w, how, feed, utc(0, 20), utc(1, 15)));
        expectOk((await openAt(w, how, feed, utc(0, 19, 59, 59), utc(1, 19, 59, 59))).sent);
      }
    }
  }, 240_000);

  test("a crypto feed opens and ends on a Saturday night, at each opening", async () => {
    const w = await inWorld("mainnet", rolesWorld);
    expectOk((await openAt(w, "paid", "crypto", utc(5, 23), utc(6, 23))).sent);
    expectOk((await openAt(w, "credit", "crypto", utc(5, 23, 1), utc(6, 23, 30))).sent);
    expectOk((await openAt(w, "house", "crypto", utc(5, 23, 2), utc(7, 1))).sent);
  }, 120_000);
});
