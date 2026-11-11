/**
 * Purpose: the card's words without a browser: the change since the week before (and "first week" without one), the
 *          dates across a month, the line of the last weeks (none under three), the partner and community totals, and
 *          the caption: @brotmarkets and #buildinpublic always in it, never past 280 characters.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { describe, expect, test } from "bun:test";

import { cardModel, change, HANDLE, HASHTAG, weekDates } from "./card-model";
import type { WeekInput } from "./schemas";

const week = (n: number, over: Partial<WeekInput> = {}): WeekInput => ({
  week: n,
  starts: "2026-11-02",
  bakers: 100 * n,
  campaigns: 10 * n,
  partners: { talking: 9, confirmed: 3 },
  community: { discord: 500, x: 300, waitlist: 200 },
  bugsFixed: 4,
  releases: ["Wallet verify on Discord"],
  bugs: ["Wallet reconnect after reload"],
  ...over,
});

describe("the card's figures", () => {
  test("a change is signed, and none without a week before", () => {
    expect(change(312, 271)).toBe("+41");
    expect(change(10, 13)).toBe("−3");
    expect(change(5, 5)).toBe("no change");
    expect(change(5, undefined)).toBeNull();
  });

  test("the first week says so; the next one shows its change", () => {
    expect(cardModel(week(1), []).hero.note).toBe("first week");
    const m = cardModel(week(2, { bakers: 1_240 }), [week(1)]);
    expect(m.hero).toEqual({ label: "BAKERS IN THE BETA", value: "1,240", note: "+1,140 this week" });
    expect(m.title).toBe("BUILD LOG · WEEK 02");
  });

  test("partner projects add both counts, community the three channels", () => {
    const before = week(1, { community: { discord: 400, x: 300, waitlist: 200 } });
    const [, partners, community] = cardModel(week(2), [before]).tiles;
    expect(partners).toEqual({ label: "PARTNER PROJECTS", value: "12", note: "3 confirmed" });
    expect(community).toEqual({ label: "COMMUNITY", value: "1,000", note: "+100 this week" });
  });

  test("the line needs three weeks and keeps the last eight, in order", () => {
    expect(cardModel(week(2), [week(1)]).spark).toEqual([]);
    const saved = Array.from({ length: 11 }, (_, i) => week(i + 1));
    expect(cardModel(week(12), saved).spark).toEqual([500, 600, 700, 800, 900, 1000, 1100, 1200]);
  });

  test("the week being typed replaces its saved copy", () => {
    expect(cardModel(week(2, { bakers: 7 }), [week(1), week(2)]).hero.value).toBe("7");
  });
});

describe("the dates", () => {
  test("in one month and across two", () => {
    expect(weekDates("2026-11-02")).toBe("Nov 2 – 8, 2026");
    expect(weekDates("2026-10-26")).toBe("Oct 26 – Nov 1, 2026");
  });
});

describe("the caption", () => {
  test("carries the handle and the tag, and the first release", () => {
    const c = cardModel(week(2), [week(1)]).caption;
    expect(c).toContain(HANDLE);
    expect(c).toContain(HASHTAG);
    expect(c).toContain("Shipped: Wallet verify on Discord");
    expect(c).toContain("200 bakers (+100)");
  });

  test("never passes 280 characters", () => {
    const long = "x".repeat(48);
    const c = cardModel(week(999, { bakers: 99_999_999, releases: [long] }), []).caption;
    expect(c.length).toBeLessThanOrEqual(280);
    expect(c).toContain(HASHTAG);
  });
});
