/**
 * Purpose: the dashboard's number formats: SOL rounded for the card and exact for the title, counts compacted from
 *          ten thousand, shares (none of an empty whole, "< 1%" for a sliver), bar widths, the average and "ago".
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { describe, expect, test } from "bun:test";

import { ago, barWidth, count, perItem, rate, share, sol, solExact, solRange } from "./format";

describe("the dashboard's formats", () => {
  test("SOL: two decimals from 1 SOL, four below, compact from 10,000, exact in the title", () => {
    expect(sol("0")).toBe("0 SOL");
    expect(sol("12950000000")).toBe("12.95 SOL");
    expect(sol("12000000000")).toBe("12 SOL");
    expect(sol("1999999999")).toBe("2 SOL");
    expect(sol("12340000")).toBe("0.0123 SOL");
    expect(sol("40")).toBe("< 0.0001 SOL");
    expect(sol("1234567000000000")).toBe("1.2M SOL");
    expect(sol("2500000000000")).toBe("2,500 SOL");
    expect(solExact("12950000000")).toBe("12.950000000 SOL");
  });

  test("a range of SOL, the unit once", () => {
    expect([solRange("554000000", "1004000000"), solRange("50000000", "50000000")]).toEqual([
      "0.554–1 SOL",
      "0.05 SOL",
    ]);
  });

  test("counts, shares, widths and averages", () => {
    expect([count("1284"), count("12900")]).toEqual(["1,284", "12.9K"]);
    expect([share("1", "4"), share("1", "1000"), share("0", "0")]).toEqual(["25%", "< 1%", "–"]);
    expect(["135/266", "1/3", "2/3", "1/1", "0/0"].map((r) => rate(...(r.split("/") as [string, string])))).toEqual([
      ...["50.8%", "33.3%", "66.7%", "100.0%", "–"],
    ]);
    expect([barWidth("5", "10"), barWidth("1", "1000"), barWidth("0", "10"), barWidth("3", "0")]).toEqual([
      "50%",
      "2%",
      "0%",
      "0%",
    ]);
    expect([perItem("10", "3"), perItem("10", "0")]).toEqual(["3", "0"]);
  });

  test("ago, against the indexer's clock", () => {
    expect([ago("1000", "1030"), ago("1000", "4600"), ago("1000", "200000"), ago(null, "1")]).toEqual([
      "1m ago",
      "1h ago",
      "2d ago",
      "–",
    ]);
  });
});
