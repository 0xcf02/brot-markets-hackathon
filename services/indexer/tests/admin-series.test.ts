/**
 * Purpose: the team's series and retention (the admin panel's chart and its 7-day retention) on hand-built files, no
 *          cluster: each period's buckets end with the one holding the clock (a UTC day, a week from Monday, a month
 *          from its first day) and have no holes; the fixture's volume, entries, active wallets and Brot's fees land in
 *          the right day and month and add up to the totals; and a wallet counts as returned only when it was active
 *          14 to 7 days ago and again in the last 7.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ADMIN_SERIES_SIZE } from "@brot/sdk/schemas";

import { computeAdminMetrics } from "../src/admin/routes";
import { bucketStarts } from "../src/admin/series";
import { openStore } from "../src/db/store";
import { adminFile, NOW, SOL, sol, W } from "./admin-file";
import { addCampaign, addEntry, AT, DAY } from "./rows";

const { store, close } = adminFile();
afterAll(close);
const { series } = computeAdminMetrics(store, NOW);
const sum = (values: string[]) => values.reduce((a, v) => a + BigInt(v), 0n).toString();

describe("the series", () => {
  test("each period ends with the bucket holding the clock, in steps without holes", () => {
    const day = bucketStarts("day", NOW);
    expect(day).toHaveLength(ADMIN_SERIES_SIZE.day);
    expect(day.at(-1)).toBe(Math.floor(NOW / DAY) * DAY);
    expect(day.slice(1).every((s, i) => s - day[i] === DAY)).toBe(true);
    const week = bucketStarts("week", NOW);
    const monday = week.at(-1)!;
    expect([new Date(monday * 1_000).getUTCDay(), monday <= NOW && NOW < monday + 7 * DAY]).toEqual([1, true]);
    expect(week.slice(1).every((s, i) => s - week[i] === 7 * DAY)).toBe(true);
    const month = bucketStarts("month", NOW).map((s) => new Date(s * 1_000).toISOString().slice(0, 10));
    // NOW is 2027-02-14: twelve first days, March 2026 to February 2027.
    expect([month[0], month.at(-1), month.length]).toEqual(["2026-03-01", "2027-02-01", 12]);
  });

  test("days: today's entry and fees, two and three days ago, and the 30-day-old campaign left out", () => {
    const today = series.day.at(-1)!;
    expect([today.volume, today.entries, today.wallets, today.revenue]).toEqual([sol(3), "1", "2", sol(1.27)]);
    expect([series.day.at(-3)!.volume, series.day.at(-4)!.volume]).toEqual([sol(5), sol(1)]);
    expect(sum(series.day.map((b) => b.volume))).toBe(sol(9));
  });

  test("months and weeks add up to the totals; January's wallets and February's", () => {
    const [jan, feb] = series.month.slice(-2);
    expect([jan.volume, jan.entries, jan.wallets, feb.volume, feb.entries, feb.wallets]).toEqual([
      sol(3),
      "2",
      "3",
      sol(9),
      "3",
      "6",
    ]);
    for (const period of ["week", "month"] as const) {
      expect(sum(series[period].map((b) => b.volume))).toBe(sol(12));
      expect(sum(series[period].map((b) => b.revenue))).toBe(sol(1.27));
    }
  });
});

describe("the 7-day retention", () => {
  test("of the wallets active 14 to 7 days ago, those active again in the last 7", () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-indexer-admin-"));
    const one = openStore(join(dir, "index.sqlite"));
    try {
      const c = addCampaign(one, { address: AT(7), id: "30" });
      addEntry(one, c, W(1), "Yes", SOL, { block_time: NOW - 10 * DAY });
      addEntry(one, c, W(1), "No", SOL, { block_time: NOW - 2 * DAY });
      addEntry(one, c, W(2), "Yes", SOL, { block_time: NOW - 10 * DAY });
      addEntry(one, c, W(3), "Yes", SOL, { block_time: NOW - DAY / 2 });
      expect(computeAdminMetrics(one, NOW).wallets.retention_7d).toEqual({ base: "2", returned: "1" });
    } finally {
      one.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
