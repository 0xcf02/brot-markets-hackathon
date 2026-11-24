/**
 * Purpose: P-1c in the keeper (src/feed-wait.ts; QUESTION-FORMATS-SPEC 1.0.2 section 7.10), as the fix round narrowed it
 *          (red team H2, diff audit M-1): a kind 0 campaign on gold or an equity is held only while resolving it now
 *          would void it `StaleFeed` (proof.rs: its sponsored account published at or before the deadline and older than
 *          `deadline − max(max_age, 600 s)`), and never inside the 60 s YES-proof window. A touch before the deadline is
 *          recorded as YES within the window; a NO is recorded at once; a Friday close waits the weekend out; a US
 *          holiday and an early close wait for the next session; the 96-hour bound ends the wait (reported once); kind
 *          8, a feed priced around the clock, an unreadable account and another exponent are never held; the
 *          prefilter skips while it waits; the standby's watcher keeps the window's YES and then leaves such a campaign
 *          to the cycle. The account is a captured Pyth `PriceUpdateV2` (tests/fixtures), its feed id and publish time
 *          changed.
 * Version: 0.2.0 (the fix round: held only on a stale void, never in the proof window; kind 8 dropped)
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  PYTH_RECEIVER_ID,
  readPriceUpdate,
  ReaderKind,
  type Campaign,
  type ChainTime,
  type Cluster,
} from "@brot/sdk/read";

import type { OpenCampaign } from "../src/campaigns";
import { FEED_WAIT_MAX_SECS, feedWait, wouldVoidStale } from "../src/feed-wait";
import { worthSimulating } from "../src/prefilter";
import { priceCampaigns } from "../src/watcher";

const hexBytes = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((b) => parseInt(b, 16)));
const GOLD = "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2"; // Metal.XAU/USD, both lists
const GLXY = "67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa"; // Equity.US.GLXY/USD, mainnet's
const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"; // Crypto.SOL/USD
const utc = (y: number, m: number, d: number, h: number, min = 0, s = 0) =>
  BigInt(Date.UTC(y, m - 1, d, h, min, s) / 1_000);
const FIXTURE = new Uint8Array(readFileSync("tests/fixtures/pyth-sol-usd-devnet.bin"));
const EXPONENT = readPriceUpdate(PYTH_RECEIVER_ID, FIXTURE, SOL).exponent;

/** The feed's sponsored account, published at `publishTime`. */
function account(feed: string, publishTime: bigint) {
  const data = new Uint8Array(FIXTURE);
  data.set(hexBytes(feed), 41);
  new DataView(data.buffer).setBigInt64(93, publishTime, true);
  return { address: "x", owner: PYTH_RECEIVER_ID, data };
}
const campaign = (feed: string, deadlineAt: bigint, over: Record<string, unknown> = {}) =>
  ({
    ...{ kind: ReaderKind.PriceTouch, feedId: hexBytes(feed), deadlineAt, metricAccount: "x" },
    ...{ maxAge: 60, priceExponent: EXPONENT, ...over },
  }) as unknown as Campaign;
const clock = (unix: bigint): ChainTime => ({ slot: 1n, epoch: 0n, unixTimestamp: unix });
const wait = (c: Campaign, published: bigint, at: bigint, cluster: Cluster = "devnet") =>
  feedWait(c, account(Buffer.from(c.feedId).toString("hex"), published), clock(at), cluster);
const why = (w: ReturnType<typeof wait>) => (w?.hold ? w.why : null);
/** Ten minutes and a second before the deadline: the program would void it as a stale feed. */
const STALE = 601n;

describe("P-1c: held only while resolving now would void it as a stale feed", () => {
  test("the stale bound is the program's: published at or before D and older than D − max(max_age, 600 s)", () => {
    const D = utc(2026, 11, 20, 19);
    expect(wouldVoidStale(campaign(GOLD, D), D - 600n)).toBe(false);
    expect(wouldVoidStale(campaign(GOLD, D), D - STALE)).toBe(true);
    expect(wouldVoidStale(campaign(GOLD, D, { maxAge: 3_600 }), D - STALE)).toBe(false);
    expect(wouldVoidStale(campaign(GOLD, D, { maxAge: 3_600 }), D - 3_601n)).toBe(true);
  });

  test("never inside the 60 s YES-proof window: a touch at D − 10 recorded YES at D + 20 is not held", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    expect(wait(c, D - 10n, D + 20n)).toBeNull();
    expect(wait(c, D - STALE, D + 20n)).toBeNull();
    expect(wait(c, D - STALE, D + 60n)).toBeNull();
    expect(why(wait(c, D - STALE, D + 61n))).toContain("no Gold update since the deadline");
  });

  test("a NO now is not held: an account published after the deadline, or recent enough before it", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    expect(wait(c, D + 30n, D + 120n)).toBeNull();
    expect(wait(c, D - 100n, D + 120n)).toBeNull();
  });

  test("a Friday close: with no update after it the weekend is waited out; the first one after resolves", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    expect(why(wait(c, D - STALE, utc(2026, 11, 21, 12)))).toContain("weekly closed hours");
    expect(why(wait(c, D - STALE, utc(2026, 11, 22, 23, 30)))).toContain("weekly closed hours");
    expect(wait(c, utc(2026, 11, 23, 0, 0, 10), utc(2026, 11, 23, 0, 0, 30))).toBeNull();
  });

  test("a US holiday (Thanksgiving): no update all day, inside the weekday window, is waited out", () => {
    const D = utc(2026, 11, 26, 16);
    const c = campaign(GLXY, D);
    const lastWednesday = utc(2026, 11, 25, 19, 59, 59);
    expect(why(wait(c, lastWednesday, utc(2026, 11, 26, 19, 30), "mainnet"))).toContain("a holiday or an early close");
    expect(wait(c, utc(2026, 11, 27, 14, 30, 5), utc(2026, 11, 27, 14, 31), "mainnet")).toBeNull();
  });

  test("an early close (equities to 18:00 UTC on 2026-11-27): nothing until Monday's session", () => {
    const D = utc(2026, 11, 27, 19);
    const c = campaign(GLXY, D);
    const close = utc(2026, 11, 27, 17, 59, 59);
    expect(why(wait(c, close, utc(2026, 11, 27, 19, 30), "mainnet"))).toContain("a holiday or an early close");
    expect(why(wait(c, close, utc(2026, 11, 28, 12), "mainnet"))).toContain("weekly closed hours");
    expect(wait(c, utc(2026, 11, 30, 14, 30, 10), utc(2026, 11, 30, 14, 31), "mainnet")).toBeNull();
  });

  test("bounded: 96 hours after the deadline the wait ends, reported, and the program decides", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    expect(wait(c, D - STALE, D + FEED_WAIT_MAX_SECS)?.hold).toBe(true);
    expect(wait(c, D - STALE, D + FEED_WAIT_MAX_SECS + 1n)).toEqual({ hold: false, ended: true });
  });

  test("never held: kind 8, a feed priced around the clock, another kind, devnet's equities, another exponent", () => {
    const D = utc(2026, 11, 20, 19);
    const at = utc(2026, 11, 21, 12);
    expect(wait(campaign(GOLD, D, { kind: ReaderKind.PriceAtClose }), D - STALE, at)).toBeNull();
    expect(wait(campaign(SOL, D), D - STALE, at)).toBeNull();
    expect(wait(campaign(GOLD, D, { kind: ReaderKind.SupplyAtMost }), D - STALE, at)).toBeNull();
    expect(wait(campaign(GLXY, D), D - STALE, at, "devnet")).toBeNull(); // devnet's lists hold no equity
    expect(wait(campaign(GOLD, D, { priceExponent: EXPONENT - 1 }), D - STALE, at)).toBeNull();
    const garbled = { address: "x", owner: PYTH_RECEIVER_ID, data: new Uint8Array(40) };
    expect(feedWait(campaign(GOLD, D), garbled as never, clock(at), "devnet")).toBeNull();
  });

  test("the prefilter skips while it waits and reports the bound's end; the standby keeps the window's YES", () => {
    const D = utc(2026, 11, 20, 19);
    const c = campaign(GOLD, D);
    const held = worthSimulating(c, account(GOLD, D - STALE), clock(utc(2026, 11, 21, 12)));
    expect(held).toEqual({ simulate: false, why: expect.stringContaining("weekly closed hours") });
    expect(worthSimulating(c, account(GOLD, D + 5n), clock(D + 61n))).toEqual({
      simulate: true,
      why: "past the deadline",
    });
    expect(worthSimulating(c, account(GOLD, D - STALE), clock(D + FEED_WAIT_MAX_SECS + 1n))).toMatchObject({
      ...{ simulate: true, feedWaitEnded: true },
    });
    const open = (feed: string): OpenCampaign => ({ address: feed, campaign: campaign(feed, D) }) as OpenCampaign;
    const listed = (at: bigint) => priceCampaigns([open(GOLD), open(SOL)], "devnet", at).map((o) => String(o.address));
    expect(listed(D - 1n)).toEqual([GOLD, SOL]);
    expect(listed(D + 60n)).toEqual([GOLD, SOL]);
    expect(listed(D + 61n)).toEqual([SOL]);
  });
});
