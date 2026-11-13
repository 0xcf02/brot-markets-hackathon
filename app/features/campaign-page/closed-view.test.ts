/**
 * Purpose: what a closed campaign's page says (2026-11-12): the result and a void's public reason in the live page's
 *          words, the pot by side with the prize and the added prizes, the entries, what was paid out, the four dates
 *          (UTC, exact), a USDC campaign in its own units, and which closed campaign a link means (`?opening=`, else the
 *          one closed last), so two campaigns at one id are never mixed. The two IslandDAO check-in campaigns are the
 *          fixtures (closed-fixtures.ts).
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history
 */
import { describe, expect, test } from "bun:test";
import { VoidReason } from "@brot/sdk/read";

import { EMPTY_CLOSED, ISLAND_FIRST, ISLAND_SECOND, PRICE_VOID } from "../campaigns/closed-fixtures";
import { openingParam, pickClosed } from "./closed-pick";
import { CLOSED, closedFacts, voidWhy } from "./closed-view";
import { VOID_REASON } from "./copy-states";

describe("what the page says of a closed campaign", () => {
  test("the IslandDAO campaign that ended NO: result, pot by side, bakers, payout and dates", () => {
    const f = closedFacts(ISLAND_SECOND);
    expect(f).toMatchObject({ money: "SOL", result: "NO", why: null, entries: 12, prize: null, sponsor: null });
    expect([f.yes, f.no, f.pot]).toEqual(["14.1000", "9.2500", "23.3500"]);
    expect([f.paid, f.paidBakers]).toEqual(["32.0529", "32.0529"]);
    expect(f.dates).toEqual([
      [CLOSED.opened, "2026-11-10 14:28:47 UTC"],
      [CLOSED.entriesClosed, "2026-11-11 17:52:12 UTC"],
      [CLOSED.deadline, "2026-11-12 03:00:00 UTC"],
      [CLOSED.closed, "2026-11-12 09:02:13 UTC"],
    ]);
  });

  test("a void gives the live page's own reason; a YES or NO never shows one", () => {
    const f = closedFacts(PRICE_VOID);
    expect(f).toMatchObject({ result: "Voided", prize: "4.5000", entries: 1, paid: "2.0000" });
    expect(f.why).toBe(VOID_REASON[VoidReason.StaleFeed]);
    expect(f.why).toContain("price feed stopped updating");
    expect(closedFacts({ ...ISLAND_FIRST, void_reason: "StaleFeed" }).why).toBeNull();
    expect(voidWhy("CreatorCancelled")).toContain("creator cancelled");
    expect(voidWhy("NotAReason")).toBeNull();
    expect(voidWhy(null)).toBeNull();
  });

  test("the added prizes count in the pot; a campaign nobody entered says so", () => {
    expect(closedFacts({ ...ISLAND_FIRST, sponsor_prize_lamports: "2500000000" })).toMatchObject({
      sponsor: "2.5000",
      pot: "4.0000",
    });
    const f = closedFacts(EMPTY_CLOSED);
    expect([f.entries, f.paid, f.yes]).toEqual([0, "0.0000", "0.0000"]);
  });

  test("a USDC campaign is in token units, never lamports", () => {
    const f = closedFacts({
      ...ISLAND_FIRST,
      currency: "Usdc",
      pool_yes: "25000000",
      pool_no: "5000000",
      paid_total: "27000000",
    });
    expect(f).toMatchObject({ money: "USDC", yes: "25.00", no: "5.00", pot: "30.00", paid: "27.00" });
  });

  test("a missing close time reads as unknown, not as the epoch", () => {
    expect(closedFacts({ ...ISLAND_FIRST, closed_at: null }).dates[3]).toEqual([CLOSED.closed, CLOSED.unknownDate]);
  });
});

describe("which closed campaign a link means", () => {
  const all = [
    { ...PRICE_VOID, opening: 2 },
    { ...PRICE_VOID, opening: 1 },
  ];

  test("?opening= names one; without it, the one closed last (the list is newest close first)", () => {
    expect(pickClosed(all, null)?.opening).toBe(2);
    expect(pickClosed(all, 1)?.opening).toBe(1);
    expect(pickClosed(all, 3)).toBeNull();
    expect(pickClosed([], null)).toBeNull();
  });

  test("the parameter is a whole number from 1; anything else means no opening", () => {
    expect([openingParam("2"), openingParam(["3", "4"]), openingParam("999999")]).toEqual([2, 3, 999_999]);
    for (const bad of [undefined, "", "0", "-1", "1.5", "01", "abc", "1000000", "2 "])
      expect(openingParam(bad)).toBeNull();
  });
});
