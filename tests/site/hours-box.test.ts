/**
 * Purpose: the creation box on gold's hours (QUESTION-FORMATS-SPEC 1.0.2 sections 7.10 and 14, P-1c), each draft read
 *          through the site's RPC, checked by `checkBox` and its arguments sent straight to the program: outside the
 *          weekday window the box says why in its own words, at the deadline or at the asset, once, and the program
 *          refuses the same arguments (`OutsideMarketWindow`); in the window's last minute, on a US holiday, after an
 *          early close or past the site's list, the box alone refuses, before the wallet is asked, and the program would
 *          accept; inside, and for a crypto feed on a Saturday night, nothing stops the draft. Needs the SBF build.
 *          Filter: `bun test tests/ -t "the box on gold's hours"`.
 * Version: 0.2.0 (Sprint 45's fix round: the words as objects, US exchange holidays, the last minute's own words, the
 *          early close's margin)
 * Sprint:  45 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";

import { bytesToHex, rowOf } from "@brot/sdk/read";

import { readyToReview, type Issue } from "../../app/features/open-campaign/check";
import { HOURS_REFUSALS } from "../../app/features/feed-hours/copy";
import type { Draft } from "../../app/features/open-campaign/draft";
import { openingWorld, type OpeningWorld } from "../brot/opening";
import { utc, XAU_FEED_ID, xauAccount } from "../brot/p1-support";
import * as P from "../brot/program";
import { expectError, expectOk, setPriceAccount, setTime } from "../brot/setup";
import { boxThenProgram, BTC, closeChains, PRICE_DRAFT } from "./open-cases";

afterEach(closeChains);

const GOLD = bytesToHex(XAU_FEED_ID);
const TAGS = ["Outside hours", "Too late today", "US exchange holiday", "Early close", "Off the list"];
const at = (date: string, time: string) => BigInt(Date.parse(`${date}T${time}Z`) / 1000);

/** The world's clock at `t`, with SOL/USD, BTC/USD and gold (BTC/USD's bytes under gold's id) published 5 s before. */
async function clockAt(w: OpeningWorld, t: bigint) {
  setTime(w.client, t);
  const publishTime = t - 5n;
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime });
  setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { publishTime });
  setPriceAccount(w.client, await xauAccount(), "pyth-btc-usd-devnet", { publishTime, feedId: XAU_FEED_ID });
}

/** The box's verdict on a price draft on `feedHex` opened at `opens` and due at `deadlineAt`, and its hours' issues. */
async function boxAt(opens: bigint, deadlineAt: bigint, feedHex = GOLD) {
  const w = await openingWorld();
  await clockAt(w, opens);
  const draft: Draft = { ...PRICE_DRAFT, feedHex, deadline: { at: deadlineAt } };
  const run = await boxThenProgram(w, w.creator, draft);
  const hours = run.check.issues.filter((i) => TAGS.includes(i.tag));
  return { ...run, draft, hours };
}

const shape = (i: Issue) => ({ place: i.place, level: i.level, text: i.text, tag: i.tag, refusal: i.refusal });

describe("the box on gold's hours", () => {
  test("a Saturday deadline: the box says it once, at the deadline, and the program refuses the same", async () => {
    const r = await boxAt(utc(0, 12), utc(5, 12));
    const { en: text, tag } = HOURS_REFUSALS.deadlineOutside("Gold");
    expect(r.hours.map(shape)).toEqual([
      { place: "deadline", level: "refuse", text, tag, refusal: "OutsideMarketWindow" },
    ]);
    expect(r.hours[0].row).toBe(rowOf("OutsideMarketWindow"));
    expect(r.check.verdict?.ok ? null : r.check.verdict?.refusal.errorName).toBe("OutsideMarketWindow");
    expect(r.check.issues.filter((i) => i.refusal === "OutsideMarketWindow")).toHaveLength(1);
    expect(readyToReview(r.check, r.draft)).toBe(false);
    expectError(await r.program(), "OutsideMarketWindow");
  });

  test("an opening at night: refused at the asset, and by the program", async () => {
    const r = await boxAt(utc(1, 22), utc(2, 13));
    const { en: text, tag } = HOURS_REFUSALS.openingOutside("Gold");
    expect(r.hours.map(shape)).toEqual([{ place: "feed", level: "refuse", text, tag, refusal: "OutsideMarketWindow" }]);
    expectError(await r.program(), "OutsideMarketWindow");
  });

  test("the window's last minute: the box waits for the next day, which the program would not", async () => {
    const r = await boxAt(utc(1, 19, 59, 30), utc(2, 12));
    expect(r.check.verdict?.ok).toBe(true);
    const { en: text, tag } = HOURS_REFUSALS.lastMinute("Gold", "20:00");
    expect(r.hours.map(shape)).toEqual([{ place: "feed", level: "refuse", text, tag, refusal: "OutsideMarketWindow" }]);
    expect(readyToReview(r.check, r.draft)).toBe(false);
    expectOk(await r.program());
  });

  test("after Thanksgiving's early close (gold to 19:30 UTC): the site refuses, the program would accept", async () => {
    const late = await boxAt(at("2026-11-23", "12:00:00"), at("2026-11-26", "19:45:00"));
    const { en: text, tag } = HOURS_REFUSALS.earlyClose("Gold", "2026-11-26", "19:30", false);
    expect(late.hours.map(shape)).toEqual([{ place: "deadline", level: "refuse", text, tag, refusal: undefined }]);
    expect([late.check.verdict?.ok, readyToReview(late.check, late.draft)]).toEqual([true, false]);
    expectOk(await late.program());
    // The margin (kind 8's 60 s and five minutes): 19:24 refused, 19:23:59 accepted.
    const margin = await boxAt(at("2026-11-23", "12:00:00"), at("2026-11-26", "19:24:00"));
    expect(margin.hours.map((i) => [i.place, i.tag])).toEqual([["deadline", "Early close"]]);
    const before = await boxAt(at("2026-11-23", "12:00:00"), at("2026-11-26", "19:23:59"));
    expect(before.hours).toEqual([]);
    expect(readyToReview(before.check, before.draft)).toBe(true);
  });

  test("a holiday, at either end, and a deadline past the site's list", async () => {
    const christmas = await boxAt(at("2026-12-21", "12:00:00"), at("2026-12-25", "12:00:00"));
    expect(christmas.hours.map(shape)).toEqual([
      {
        place: "deadline",
        level: "refuse",
        text: HOURS_REFUSALS.holiday("Gold", "2026-12-25", false).en,
        tag: "US exchange holiday",
        refusal: undefined,
      },
    ]);
    const opening = await boxAt(at("2026-12-25", "12:00:00"), at("2026-12-28", "12:00:00"));
    expect(opening.hours.map((i) => [i.place, i.text])).toEqual([
      ["feed", HOURS_REFUSALS.holiday("Gold", "2026-12-25", true).en],
    ]);
    expect(opening.check.verdict?.ok).toBe(true);
    const past = await boxAt(utc(0, 12), at("2027-07-06", "12:00:00"));
    expect(past.hours.map((i) => [i.place, i.text, i.tag])).toEqual([
      ["deadline", HOURS_REFUSALS.offCalendar("2026-09-07", "2027-07-05", false).en, "Off the list"],
    ]);
    expect(readyToReview(past.check, past.draft)).toBe(false);
  });

  test("inside the window nothing stops gold, and a crypto feed opens on a Saturday night", async () => {
    const inside = await boxAt(utc(0, 12), utc(2, 12));
    expect([inside.hours, readyToReview(inside.check, inside.draft)]).toEqual([[], true]);
    const btc = await boxAt(utc(5, 23), utc(6, 23), BTC);
    expect([btc.hours, btc.check.verdict?.ok, readyToReview(btc.check, btc.draft)]).toEqual([[], true, true]);
    expectOk(await btc.program());
  });
});
