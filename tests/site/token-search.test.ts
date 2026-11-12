/**
 * Purpose: finding a token by its ticker or its address (Sprint 43 §7.4, prototype), pure: pools grouped by mint with
 *          the deepest first, the floor splitting what can be opened from what cannot, every token that prints a
 *          ticker listed with how many share it (a Pyth feed's counted), an exact ticker before a prefix before a
 *          name and a feed before a pool at the same rank, a pasted mint or pool found exactly whatever the tab, a
 *          ticker the SDK would not print never matched by it; and the tabs: most active from the 24-hour volume, new
 *          from the opening time, the example tags, each in its own order; the opening box's feeds and what a picked
 *          asset can be asked.
 *          Filter: `bun test tests/ -t "token search"`.
 * Version: 0.3.0 (the opening box's first search; 0.2.0, the tabs and the feeds)
 * Sprint:  43 (finding a token by its ticker), prototype
 */
import { describe, expect, test } from "bun:test";

import { pickOf, questionsOf } from "../../app/features/token-search/asset-pick";
import { feedAssets, feedsFrom } from "../../app/features/token-search/feeds";
import {
  ageText,
  priceText,
  tokensOf,
  usdShort,
  type Asset,
  type PoolRow,
} from "../../app/features/token-search/model";
import { findAssets, tabCount } from "../../app/features/token-search/tabs";

const NOW = 1_794_288_185;
const DAY = 86_400;
const A = "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk";
const B = "egoS1kE1g4JuExTcvG6bB6cg5LWpACQ469uk6DTMuJq";
const C = "3vgopg7xm3EWkXfxmWPUpcf7g939hecfqg18sLuXDzVt";
const D = "BeGY8KqKxboEwRbJd1q9H2K829jS4Rc5dEyNMYXCbV5p";
const W = "WiFxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxpump";
const P = (n: number) => `Poo${n}`.padEnd(43, "1");
const rows: PoolRow[] = [
  [A, "TOM", "Tom Cat", P(1), "SOL", 80_000, 5_000, NOW - 400 * DAY],
  [A, "TOM", "Tom Cat", P(2), "USDC", 120_000, 7_000, NOW - 2 * DAY],
  [B, "tom", "Another Tom", P(3), "SOL", 20_000, 900_000, NOW - DAY],
  [C, "TOMATO", "Red", P(4), "SOL", 900_000, 50_000, NOW - 40 * DAY],
  [D, "$USDC", "Atom coin", P(5), "SOL", 60_000, 20_000, NOW - 3 * DAY],
  [W, "WIF", "Not the WIF", P(6), "SOL", 70_000, 0, NOW - 100 * DAY],
];
const feeds = feedAssets();
const tokens = tokensOf(
  rows,
  feeds.map((f) => f.ticker),
);
const box0 = () => feeds[0]!;
const mints = (xs: readonly Asset[]) => xs.map((x) => (x.type === "pool" ? x.mint : x.pair));

describe("token search", () => {
  test("one token per mint, its pools deepest first, the floor on the deepest, volumes added", () => {
    const a = tokens.find((t) => t.mint === A)!;
    expect(a.pools.map((p) => p.usd)).toEqual([120_000, 80_000]);
    expect([a.usd, a.vol24, a.opened, a.openable]).toEqual([120_000, 12_000, NOW - 400 * DAY, true]);
    expect(tokens.find((t) => t.mint === B)!.openable).toBe(false);
  });

  test("tokens printing one ticker say so, whatever the case, a Pyth feed's ticker counted", () => {
    expect(tokens.find((t) => t.mint === A)!.sameTicker).toBe(2);
    expect(tokens.find((t) => t.mint === C)!.sameTicker).toBe(1);
    expect(tokens.find((t) => t.mint === W)!.sameTicker).toBe(2);
  });

  test("an exact ticker, then a prefix, then a name; a feed first at its rank; the shallow apart", () => {
    const found = findAssets(tokens, feeds, "all", "$tom", NOW);
    expect(mints(found.hits)).toEqual([A, C, D]);
    expect(found.shallow.map((t) => t.mint)).toEqual([B]);
    expect(mints(findAssets(tokens, feeds, "all", "wif", NOW).hits)).toEqual(["WIF/USD", W]);
  });

  test("a reserved ticker is not printed, so only the name finds it", () => {
    expect(tokens.find((t) => t.mint === D)!.ticker).toBeNull();
    expect(findAssets(tokens, feeds, "all", "atom", NOW).hits.map((a) => a.type)).toEqual(["pool"]);
  });

  test("a pasted mint or pool is found exactly, whatever the tab; an unknown address finds nothing", () => {
    expect(findAssets(tokens, feeds, "rwa", A, NOW)).toMatchObject({ mode: "address", pool: null });
    expect(findAssets(tokens, feeds, "new", P(2), NOW)).toMatchObject({ pool: P(2) });
    expect(findAssets(tokens, feeds, "all", B, NOW).shallow.map((t) => t.mint)).toEqual([B]);
    expect(findAssets(tokens, feeds, "all", "So11111111111111111111111111111111111111112", NOW).hits).toEqual([]);
  });

  test("most active: 24-hour volume at least US$10,000, most first, the shallow never listed empty", () => {
    expect(mints(findAssets(tokens, feeds, "trending", "", NOW).hits)).toEqual([C, D, A]);
  });

  test("new: opened in the last 30 days, newest first, by the token's oldest pool", () => {
    expect(mints(findAssets(tokens, feeds, "new", "", NOW).hits)).toEqual([D]);
  });

  test("the example tags: a launchpad's mint is a meme; Pyth's majors are blue chips and perps", () => {
    expect(findAssets(tokens, feeds, "meme", "", NOW).hits.some((a) => a.type === "pool" && a.mint === W)).toBe(true);
    expect(mints(findAssets(tokens, feeds, "perp", "", NOW).hits)).toEqual(["BTC/USD", "ETH/USD", "SOL/USD"]);
    expect(tabCount([...feeds, ...tokens], "rwa", NOW)).toBe(5);
    expect(feeds.some((f) => f.pair.endsWith(".RR"))).toBe(false);
  });

  test("the first tab opens on the deepest pools, then the Pyth prices, twenty at most", () => {
    const found = findAssets(tokens, feeds, "all", "  ", NOW);
    expect(found.mode).toBe("first");
    const pools = found.hits.filter((a) => a.type === "pool");
    expect(pools.every((a) => a.type === "pool" && a.openable)).toBe(true);
    expect(mints(found.hits)[0]).toBe(C);
    expect(found.hits.findIndex((a) => a.type === "feed")).toBe(pools.length);
    expect(found.hits.length).toBe(20);
    // Before the list arrives, the prices alone.
    expect(findAssets([], feeds, "all", "", NOW).hits.every((a) => a.type === "feed")).toBe(true);
  });

  test("the opening box's feeds: its read prices, gold under RWA, no redemption rate", () => {
    const box = feedsFrom([
      { hex: "aa", symbol: "XAU/USD", price: 3886.51 },
      { hex: "bb", symbol: "SSOL/SOL.RR", price: 1.18 },
      { hex: "cc", symbol: "BTC/USD", price: null },
    ]);
    expect(box.map((f) => [f.id, f.ticker, f.tags, f.price])).toEqual([
      ["aa", "XAU", ["rwa"], 3886.51],
      ["cc", "BTC", ["bluechip", "perp"], null],
    ]);
    expect([priceText(71_504.534), priceText(0.0000026794)]).toEqual(["$71,504.53", "$0.000002679"]);
  });

  test("what a picked asset can be asked: a price, or a token's pool average and burn", () => {
    const feed = box0();
    expect(questionsOf({ feed }).map((q) => pickOf({ feed }, q))).toEqual([
      { kind: "price", feedHex: feed.id },
      { kind: "close", feedHex: feed.id },
    ]);
    const token = tokens.find((t) => t.mint === A)!;
    expect(questionsOf({ token, pool: P(2) }).map((q) => pickOf({ token, pool: P(2) }, q))).toEqual([
      { kind: "average", account: P(2) },
      { kind: "burn", account: A },
    ]);
  });

  test("short dollars and ages", () => {
    expect(usdShort(3_476_096)).toBe("$3.5M");
    expect(usdShort(50_948)).toBe("$50.9K");
    expect([ageText(NOW - 3600, NOW), ageText(NOW - DAY, NOW), ageText(NOW - 12 * DAY, NOW)]).toEqual([
      "today",
      "1 day ago",
      "12 days ago",
    ]);
  });
});
