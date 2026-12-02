/**
 * Purpose: the pot card's config bound holds for the WHOLE site, not per copy of the module (Sprint 54, the Sprint 53 delta red team's L3):
 *          the built site carries `pot-card-gate.ts` in two server chunks (the page's link preview and the card's route), which would
 *          each read the config on their own and double the 17,280 requests a day a refusing RPC is asked. The state is on `globalThis`
 *          under one key, so a second copy of the module (imported here under another query, which Bun loads as a separate module)
 *          sees the first one's read, its failure and the read under way. Needs no binary. Filter: `bun test tests/ -t "two copies of the pot card gate"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";

import { forgetServerConfig } from "../../app/features/victory/pot-card-gate";

type Gate = typeof import("../../app/features/victory/pot-card-gate");
const copy = (name: string): Promise<Gate> => import(`../../app/features/victory/pot-card-gate.ts?copy=${name}`);
const CONFIG = { marker: "config" } as never;
afterEach(() => forgetServerConfig());

describe("two copies of the pot card gate", () => {
  test("are two module instances that read the config once between them", async () => {
    const [a, b] = [await copy("a"), await copy("b")];
    expect(a.serverConfig).not.toBe(b.serverConfig);
    let reads = 0;
    const read = async () => (reads++, CONFIG);
    expect(await a.serverConfig(1_000, read, 3_000, () => 1_000)).toBe(CONFIG);
    expect(await b.serverConfig(1_001, read, 3_000, () => 1_000)).toBe(CONFIG);
    expect(reads).toBe(1);
    // A read under way is shared too: both ask while it runs, one read.
    forgetServerConfig();
    let finish: (c: typeof CONFIG) => void = () => undefined;
    const slow = () => (reads++, new Promise<typeof CONFIG>((resolve) => (finish = resolve)));
    const both = Promise.all([
      a.serverConfig(2_000, slow, 3_000, () => 2_000),
      b.serverConfig(2_000, slow, 3_000, () => 2_000),
    ]);
    finish(CONFIG);
    expect(await both).toEqual([CONFIG, CONFIG]);
    expect(reads).toBe(2);
  });

  test("share a failure: a refusing RPC is asked once per five seconds by the site, not once per copy", async () => {
    const [a, b] = [await copy("c"), await copy("d")];
    let reads = 0;
    const refusing = async () => {
      reads++;
      throw new Error("429");
    };
    await expect(a.serverConfig(10_000, refusing, 3_000, () => 10_000)).rejects.toBeInstanceOf(a.ConfigUnreadable);
    await expect(b.serverConfig(10_001, refusing, 3_000, () => 10_001)).rejects.toBeInstanceOf(b.ConfigUnreadable);
    expect(reads).toBe(1);
    // After the keep both copies may ask again, and only one does.
    await expect(a.serverConfig(10_000 + a.FAILED_KEEP_MS, refusing, 3_000, () => 15_000)).rejects.toThrow();
    await expect(b.serverConfig(15_001, refusing, 3_000, () => 15_001)).rejects.toThrow();
    expect(reads).toBe(2);
  });
});
