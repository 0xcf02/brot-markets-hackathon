/**
 * Purpose: P-1c in the keeper (src/feed-wait.ts; QUESTION-FORMATS-SPEC 1.0.2 section 7.10): a kind 0 or 8 campaign on
 *          gold or an equity, past its deadline, waits for its feed's first update after the deadline, with no holiday
 *          calendar: a Friday deadline (an update after it resolves at once; none waits the weekend), a US holiday
 *          (Thanksgiving, 2026-11-26: no update until the next session), an early close (2026-11-27, equities to 18:00
 *          UTC: none until Monday), the 96-hour bound, a feed priced around the clock and the time before the deadline
 *          untouched; the prefilter skips while it waits, and the standby's watcher leaves such a campaign to the cycle.
 *          The account is a captured Pyth `PriceUpdateV2` (tests/fixtures) with its feed id and publish time changed.
 * Version: 0.1.0
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PYTH_RECEIVER_ID, ReaderKind, type Campaign, type ChainTime, type Cluster } from "@brot/sdk/read";

import type { OpenCampaign } from "../src/campaigns";
import { FEED_WAIT_MAX_SECS, feedWait } from "../src/feed-wait";
import { worthSimulating } from "../src/prefilter";
import { priceCampaigns } from "../src/watcher";

const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((b) => parseInt(b, 16)));
const GOLD = "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2"; // Metal.XAU/USD, both lists
const GLXY = "67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa"; // Equity.US.GLXY/USD, mainnet's
const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"; // Crypto.SOL/USD
const utc = (y: number, m: number, d: number, h: number, min = 0, s = 0) =>
  BigInt(Date.UTC(y, m - 1, d, h, min, s) / 1_000);

/** The feed's sponsored account, published at `publishTime`. */
function account(feed: string, publishTime: bigint) {
  const data = new Uint8Array(readFileSync("tests/fixtures/pyth-sol-usd-devnet.bin"));
  data.set(hexBytes(feed), 41);
  new DataView(data.buffer).setBigInt64(93, publishTime, true);
  return { address: "x", owner: PYTH_RECEIVER_ID, data };
}
const campaign = (feed: string, deadlineAt: bigint, kind = ReaderKind.PriceTouch) =>
  ({ kind, feedId: hexBytes(feed), deadlineAt, metricAccount: "x" }) as unknown as Campaign;
const clock = (unix: bigint): ChainTime => ({ slot: 1n, epoch: 0n, unixTimestamp: unix });
const wait = (c: Campaign, published: bigint, at: bigint, cluster: Cluster = "devnet") =>
  feedWait(c, account(Buffer.from(c.feedId).toString("hex"), published), clock(at), cluster);

describe("P-1c: gold and equities wait for their feed's first update after the deadline", () => {
  test("a Friday deadline: an update after it resolves at once; with none, the weekend is waited out", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    expect(wait(c, D + 30n, D + 60n)).toBeNull();
    expect(wait(c, D - 1n, D + 60n)?.why).toContain("no Gold update since the deadline");
    expect(wait(c, D - 1n, utc(2026, 11, 21, 12))?.why).toContain("weekly closed hours");
    expect(wait(c, D - 1n, utc(2026, 11, 22, 23, 30))?.why).toContain("weekly closed hours");
    expect(wait(c, utc(2026, 11, 23, 0, 0, 10), utc(2026, 11, 23, 0, 0, 30))).toBeNull();
  });

  test("a US holiday (Thanksgiving): no update all day, inside the weekday window, is waited out", () => {
    const D = utc(2026, 11, 26, 16);
    const c = campaign(GLXY, D);
    const lastWednesday = utc(2026, 11, 25, 19, 59, 59);
    expect(wait(c, lastWednesday, utc(2026, 11, 26, 19, 30), "mainnet")?.why).toContain("a holiday or an early close");
    expect(wait(c, utc(2026, 11, 27, 14, 30, 5), utc(2026, 11, 27, 14, 31), "mainnet")).toBeNull();
  });

  test("an early close (equities to 18:00 UTC on 2026-11-27): nothing until Monday's session", () => {
    const D = utc(2026, 11, 27, 19);
    const c = campaign(GLXY, D);
    const close = utc(2026, 11, 27, 17, 59, 59);
    expect(wait(c, close, utc(2026, 11, 27, 19, 30), "mainnet")?.why).toContain("a holiday or an early close");
    expect(wait(c, close, utc(2026, 11, 28, 12), "mainnet")?.why).toContain("weekly closed hours");
    expect(wait(c, utc(2026, 11, 30, 14, 30, 10), utc(2026, 11, 30, 14, 31), "mainnet")).toBeNull();
  });

  test("bounded: 96 hours after the deadline the program decides, whatever the feed did", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    expect(wait(c, D - 1n, D + FEED_WAIT_MAX_SECS)).not.toBeNull();
    expect(wait(c, D - 1n, D + FEED_WAIT_MAX_SECS + 1n)).toBeNull();
  });

  test("untouched: a feed priced around the clock, the time before the deadline, another kind, kind 8 the same", () => {
    const D = utc(2026, 11, 20, 19);
    expect(wait(campaign(SOL, D), D - 1n, utc(2026, 11, 21, 12))).toBeNull();
    expect(wait(campaign(GOLD, D), D - 600n, D)).toBeNull();
    expect(wait(campaign(GOLD, D, ReaderKind.SupplyAtMost), D - 1n, D + 60n)).toBeNull();
    expect(wait(campaign(GOLD, D, ReaderKind.PriceAtClose), D - 1n, D + 60n)).not.toBeNull();
    expect(wait(campaign(GLXY, D), D - 1n, D + 60n, "devnet")).toBeNull(); // devnet's lists hold no equity
  });

  test("the prefilter skips while it waits; the standby's watcher leaves it to the cycle", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    const held = worthSimulating(c, account(GOLD, D - 1n), clock(utc(2026, 11, 21, 12)));
    expect(held).toEqual({ simulate: false, why: expect.stringContaining("weekly closed hours") });
    expect(worthSimulating(c, account(GOLD, D + 5n), clock(D + 60n))).toEqual({
      simulate: true,
      why: "past the deadline",
    });
    const open = (feed: string): OpenCampaign => ({ address: feed, campaign: campaign(feed, D) }) as OpenCampaign;
    const listed = (at: bigint) => priceCampaigns([open(GOLD), open(SOL)], "devnet", at).map((o) => String(o.address));
    expect(listed(D - 1n)).toEqual([GOLD, SOL]);
    expect(listed(D + 1n)).toEqual([SOL]);
  });
});
