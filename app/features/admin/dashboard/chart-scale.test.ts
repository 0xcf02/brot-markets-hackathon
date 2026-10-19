/**
 * Purpose: the chart's arithmetic (chart-scale.ts): leading empty buckets dropped down to each period's floor, values in
 *          SOL or wallets, a clean axis above the tallest bar (whole steps for counts), short labels, and each bucket
 *          named in UTC whatever the machine's time zone.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { describe, expect, test } from "bun:test";
import type { AdminBucket } from "@brot/sdk/schemas";

import { axis, bucketName, short, strideFor, tickLabel, valueOf, visible } from "./chart-scale";

const DAY = 86_400;
const empty = (start: number): AdminBucket => ({
  start: String(start),
  volume: "0",
  entries: "0",
  wallets: "0",
  revenue: "0",
});
const OCT = Date.UTC(2026, 9, 1) / 1_000;
const months = Array.from({ length: 12 }, (_, i) => empty(Date.UTC(2025, 10 + i, 1) / 1_000));

describe("the chart's scale", () => {
  test("leading empty buckets go, down to the period's floor; a busy window keeps its first active bucket", () => {
    const young = months.map((b) => (b.start === String(OCT) ? { ...b, volume: "14585000000", wallets: "9" } : b));
    expect(visible(young, "month").map((b) => b.start)).toEqual(months.slice(-6).map((b) => b.start));
    const old = months.map((b, i) => (i === 2 ? { ...b, wallets: "1" } : b));
    expect(visible(old, "month")).toHaveLength(10);
    expect(visible(months, "month")).toHaveLength(6);
  });

  test("values in SOL or wallets; an axis a little above the tallest bar, whole steps for counts", () => {
    const b = { ...empty(OCT), volume: "14585000000", revenue: "1270000000", wallets: "9" };
    expect([valueOf(b, "volume"), valueOf(b, "revenue"), valueOf(b, "wallets")]).toEqual([14.585, 1.27, 9]);
    expect(axis(14.585, false)).toEqual({ top: 16, ticks: [0, 4, 8, 12, 16] });
    expect(axis(0.12, false)).toEqual({ top: 0.12, ticks: [0, 0.03, 0.06, 0.09, 0.12] });
    expect(axis(9, true)).toEqual({ top: 12, ticks: [0, 3, 6, 9, 12] });
    expect(axis(2, true)).toEqual({ top: 4, ticks: [0, 1, 2, 3, 4] });
    expect(axis(0, false).top).toBe(1);
  });

  test("short labels, and as many axis labels as fit", () => {
    expect([0, 0.0123, 0.25, 2.5, 14.585, 375.9, 12_400].map(short)).toEqual([
      ...["0", "0.012", "0.25", "2.5", "14.59", "376", "12.4K"],
    ]);
    expect([strideFor(6, 560), strideFor(30, 560), strideFor(30, 300)]).toEqual([1, 3, 5]);
  });

  test("names in UTC: the year on the first label and in January, the month on the first label and the 1st", () => {
    const jan = Date.UTC(2027, 0, 1) / 1_000;
    expect([tickLabel(String(OCT), "month", true), tickLabel(String(OCT), "month", false)]).toEqual([
      "Oct 2026",
      "Oct",
    ]);
    expect(tickLabel(String(jan), "month", false)).toBe("Jan 2027");
    const day19 = String(OCT + 18 * DAY);
    expect([
      tickLabel(String(OCT), "day", false),
      tickLabel(day19, "day", false),
      tickLabel(day19, "day", true),
    ]).toEqual(["Oct 1", "19", "Oct 19"]);
    expect(tickLabel(String(OCT + 12 * DAY), "week", false)).toBe("Oct 13");
    expect(bucketName(String(OCT), "month")).toBe("October 2026");
    expect(bucketName(String(OCT + 12 * DAY), "week")).toBe("Week of Oct 13");
    expect(bucketName(String(OCT + 18 * DAY), "day")).toBe("Mon, Oct 19");
  });
});
