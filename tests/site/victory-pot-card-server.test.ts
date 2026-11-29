/**
 * Purpose: the pot card's server side after Sprint 53 (the Sprint 52 delta red team L9): the config read the card route and every preview
 *          wait on has a time limit (3,000 ms), is shared by every request that asks while it runs, and a failed read is kept 5 seconds
 *          (a good one 60) FROM THE READ'S END; a read is ONE request (no waits for a 429), counted here through the real transport with a
 *          counting `fetch`; a failed read throws (the route's 503), a missing account is `null` (404); `SITE_ORIGIN` is read at request time
 *          and, unset or bad, fails closed with one fixed line in the log (never its text). Needs no binary.
 *          Filter: `bun test tests/ -t "the pot card's server side"`.
 * Version: 0.2.0 (the fix round: one request a read, a failure throws, kept from its end, fail closed)
 * Sprint:  53 (lane qw)
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  CONFIG_LIMIT_MS,
  ConfigUnreadable,
  FAILED_KEEP_MS,
  forgetServerConfig,
  KEEP_MS,
  serverConfig,
} from "../../app/features/victory/pot-card-gate";
import { forgetSiteWarning, potSiteOf, SITE_ORIGIN_BAD, SITE_ORIGIN_UNSET } from "../../app/features/victory/pot-site";

const CONFIG = { marker: "config" } as never;
afterEach(() => forgetServerConfig());

describe("the pot card's server side", () => {
  test("the numbers: a 3,000 ms limit, a good read kept 60 s, a failed one 5 s", () => {
    expect([CONFIG_LIMIT_MS, KEEP_MS, FAILED_KEEP_MS]).toEqual([3_000, 60_000, 5_000]);
  });

  test("requests that ask while a read runs share it", async () => {
    let reads = 0;
    let finish: (c: typeof CONFIG) => void = () => undefined;
    const read = () => {
      reads += 1;
      return new Promise<typeof CONFIG>((resolve) => (finish = resolve));
    };
    // `ended` is the clock of the read's end: a test says when it ended.
    const at = (t: number) => () => t;
    const all = [
      serverConfig(1_000, read, 3_000, at(1_000)),
      serverConfig(1_000, read, 3_000, at(1_000)),
      serverConfig(1_001, read, 3_000, at(1_000)),
    ];
    finish(CONFIG);
    expect(await Promise.all(all)).toEqual([CONFIG, CONFIG, CONFIG]);
    expect(reads).toBe(1);
    // A good read is kept for the next 60 s and asked again after.
    expect(await serverConfig(1_000 + KEEP_MS - 1, read)).toBe(CONFIG);
    expect(reads).toBe(1);
    const again = serverConfig(1_000 + KEEP_MS, read, 3_000, at(1_000 + KEEP_MS));
    finish(CONFIG);
    await again;
    expect(reads).toBe(2);
  });

  test("a failed read throws (the route's 503), is kept five seconds, not asked again by every request, then asked again", async () => {
    let reads = 0;
    const refusing = async () => {
      reads += 1;
      throw new Error("429");
    };
    await expect(serverConfig(10_000, refusing, 3_000, () => 10_000)).rejects.toBeInstanceOf(ConfigUnreadable);
    await expect(serverConfig(10_000 + FAILED_KEEP_MS - 1, refusing)).rejects.toBeInstanceOf(ConfigUnreadable);
    expect(reads).toBe(1);
    await expect(serverConfig(10_000 + FAILED_KEEP_MS, refusing, 3_000, () => 15_000)).rejects.toBeInstanceOf(
      ConfigUnreadable,
    );
    expect(reads).toBe(2);
  });

  test("a read that finds no account is null (formats off, a 404), kept five seconds, and is not a failure", async () => {
    let reads = 0;
    const missing = async () => {
      reads += 1;
      return null;
    };
    expect(await serverConfig(30_000, missing, 3_000, () => 30_000)).toBeNull();
    expect(await serverConfig(30_000 + FAILED_KEEP_MS - 1, missing)).toBeNull();
    expect(reads).toBe(1);
  });

  test("the failure is kept five seconds from the read's END, not from the request that started it (differential M2, red team L8c)", async () => {
    const hanging = (signal: AbortSignal) =>
      new Promise<never>(() => signal.addEventListener("abort", () => undefined));
    // The read began at 40,000 and was abandoned at 43,000: kept until 48,000, not 45,000.
    await expect(serverConfig(40_000, hanging, 20, () => 43_000)).rejects.toBeInstanceOf(ConfigUnreadable);
    let asked = 0;
    const read = async () => (asked++, CONFIG);
    await expect(serverConfig(47_999, read)).rejects.toBeInstanceOf(ConfigUnreadable);
    expect(asked).toBe(0);
    expect(await serverConfig(48_000, read, 3_000, () => 48_000)).toBe(CONFIG);
    expect(asked).toBe(1);
  });

  test("a read that never answers is abandoned at the limit, its request aborted, and it fails", async () => {
    let aborted = false;
    const hanging = (signal: AbortSignal) =>
      new Promise<never>(() => signal.addEventListener("abort", () => (aborted = true)));
    const started = Date.now();
    await expect(serverConfig(20_000, hanging, 30, () => 20_030)).rejects.toBeInstanceOf(ConfigUnreadable);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(aborted).toBe(true);
  });

  test("one read of a refusing RPC sends ONE HTTP request through the real transport (not up to three), so one a 5 s cycle at most", async () => {
    const real = globalThis.fetch;
    let sent = 0;
    globalThis.fetch = (async () => {
      sent += 1;
      return new Response("slow down", { status: 429 });
    }) as unknown as typeof fetch;
    try {
      await expect(serverConfig(50_000, undefined, 3_000, () => 50_000)).rejects.toBeInstanceOf(ConfigUnreadable);
      expect(sent).toBe(1);
      // Inside the five seconds nothing more goes out, however many requests ask.
      await Promise.all(Array.from({ length: 25 }, () => serverConfig(52_000).catch(() => null)));
      expect(sent).toBe(1);
      // The daily bound the code's comment states: one request per five seconds is 17,280 a day.
      expect((24 * 3_600_000) / FAILED_KEEP_MS).toBe(17_280);
    } finally {
      globalThis.fetch = real;
    }
  });

  test("SITE_ORIGIN: an origin is used with the site's base path; unset, empty, a path, a query or a login is no address, said once in the log", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      forgetSiteWarning();
      expect(potSiteOf("https://v5.brot.markets")?.origin).toStartWith("https://v5.brot.markets");
      expect(potSiteOf("https://v5.brot.markets/")?.host).toStartWith("v5.brot.markets");
      expect(warn).not.toHaveBeenCalled();
      for (const bad of [
        "https://brot.markets/v5",
        "https://brot.markets/?x=1",
        "https://u:p@brot.markets",
        "ftp://x.test",
        "not a url",
      ])
        expect([bad, potSiteOf(bad)]).toEqual([bad, null]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toBe(SITE_ORIGIN_BAD);
      expect(String(warn.mock.calls[0]![0])).not.toContain("u:p");
      // Unset or empty: no address, and its own fixed line once (no value is printed).
      expect(potSiteOf("")).toBeNull();
      expect(potSiteOf("  ")).toBeNull();
      expect(warn).toHaveBeenCalledTimes(2);
      expect(String(warn.mock.calls[1]![0])).toBe(SITE_ORIGIN_UNSET);
    } finally {
      warn.mockRestore();
      forgetSiteWarning();
    }
  });
});
