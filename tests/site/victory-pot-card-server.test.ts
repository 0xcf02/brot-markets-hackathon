/**
 * Purpose: the pot card's server side after Sprint 53 (the Sprint 52 delta red team L9): the config read the card route and every preview
 *          wait on has a time limit (3,000 ms), is shared by every request that asks while it runs, and a failed read is kept 5 seconds
 *          (a good one 60); `SITE_ORIGIN` is read at request time, and a setting that carries a path, a query or a login is refused with
 *          one line in the server's log (never its text) instead of dropping the path silently. Needs no binary.
 *          Filter: `bun test tests/ -t "the pot card's server side"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  CONFIG_LIMIT_MS,
  FAILED_KEEP_MS,
  forgetServerConfig,
  KEEP_MS,
  serverConfig,
} from "../../app/features/victory/pot-card-gate";
import { forgetSiteWarning, potSiteOf } from "../../app/features/victory/pot-site";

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
    const all = [serverConfig(1_000, read), serverConfig(1_000, read), serverConfig(1_001, read)];
    finish(CONFIG);
    expect(await Promise.all(all)).toEqual([CONFIG, CONFIG, CONFIG]);
    expect(reads).toBe(1);
    // A good read is kept for the next 60 s and asked again after.
    expect(await serverConfig(1_000 + KEEP_MS - 1, read)).toBe(CONFIG);
    expect(reads).toBe(1);
    const again = serverConfig(1_000 + KEEP_MS, read);
    finish(CONFIG);
    await again;
    expect(reads).toBe(2);
  });

  test("a failed or missing read is kept five seconds, not asked again by every request, then asked again", async () => {
    let reads = 0;
    const refusing = async () => {
      reads += 1;
      throw new Error("429");
    };
    expect(await serverConfig(10_000, refusing)).toBeNull();
    expect(await serverConfig(10_000 + FAILED_KEEP_MS - 1, refusing)).toBeNull();
    expect(reads).toBe(1);
    expect(await serverConfig(10_000 + FAILED_KEEP_MS, refusing)).toBeNull();
    expect(reads).toBe(2);
  });

  test("a read that never answers is abandoned at the limit, its request aborted, and the answer is null", async () => {
    let aborted = false;
    const hanging = (signal: AbortSignal) =>
      new Promise<never>(() => signal.addEventListener("abort", () => (aborted = true)));
    const started = Date.now();
    expect(await serverConfig(20_000, hanging, 30)).toBeNull();
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(aborted).toBe(true);
  });

  test("SITE_ORIGIN: an origin is used with the site's base path; a path, a query or a login is refused once in the log", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      forgetSiteWarning();
      expect(potSiteOf("https://v5.brot.markets").origin).toStartWith("https://v5.brot.markets");
      expect(potSiteOf("https://v5.brot.markets/").host).toStartWith("v5.brot.markets");
      expect(warn).not.toHaveBeenCalled();
      // The finding: a path in the setting used to be dropped without a word.
      for (const bad of [
        "https://brot.markets/v5",
        "https://brot.markets/?x=1",
        "https://u:p@brot.markets",
        "ftp://x.test",
        "not a url",
      ]) {
        expect([bad, potSiteOf(bad).host.startsWith("brot.markets")]).toEqual([bad, true]);
      }
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).not.toContain("u:p");
      // Unset or empty: the default, with no warning.
      forgetSiteWarning();
      warn.mockClear();
      expect(potSiteOf(undefined).host.startsWith("brot.markets")).toBe(true);
      expect(potSiteOf("  ").host.startsWith("brot.markets")).toBe(true);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      forgetSiteWarning();
    }
  });
});
