/**
 * Purpose: the anonymous mode's keys and estimates, offline: the same signature gives the same campaign wallet (so a
 *          person finds it again on any device), every index and every scope gives a different key, a malformed
 *          signature or index is refused, and the page's exit-fee estimate equals the Cloak SDK's own.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import { describe, expect, test } from "bun:test";
import { calculateFeeBigint } from "@cloak.dev/sdk";

import {
  ANONYMOUS_MESSAGE,
  campaignWalletSeed,
  estimateExitFee,
  fromHex,
  masterFromSignature,
  noteSpendKey,
  toHex,
} from "./keys";

const signature = Uint8Array.from({ length: 64 }, (_, i) => i);
const other = Uint8Array.from({ length: 64 }, (_, i) => 255 - i);

describe("anonymous mode keys", () => {
  test("one signature, one set of keys, on every run", async () => {
    const a = await masterFromSignature(signature);
    const b = await masterFromSignature(signature);
    expect(toHex(a)).toBe(toHex(b));
    expect(toHex(await campaignWalletSeed(a, 0))).toBe(toHex(await campaignWalletSeed(b, 0)));
  });

  test("another wallet's signature opens other keys", async () => {
    const a = await masterFromSignature(signature);
    const b = await masterFromSignature(other);
    expect(toHex(a)).not.toBe(toHex(b));
  });

  test("every wallet index and every note scope is its own key", async () => {
    const master = await masterFromSignature(signature);
    const keys = await Promise.all([
      campaignWalletSeed(master, 0),
      campaignWalletSeed(master, 1),
      noteSpendKey(master, "main"),
      noteSpendKey(master, 0),
      noteSpendKey(master, 1),
    ]);
    expect(new Set([toHex(master), ...keys.map(toHex)]).size).toBe(6);
    for (const key of keys) expect(key.length).toBe(32);
  });

  test("a signature is 64 bytes and an index a u32", async () => {
    await expect(masterFromSignature(new Uint8Array(63))).rejects.toThrow("64 bytes");
    const master = await masterFromSignature(signature);
    await expect(campaignWalletSeed(master, -1)).rejects.toThrow("u32");
    await expect(campaignWalletSeed(master, 1.5)).rejects.toThrow("u32");
  });

  test("hex round-trips and refuses anything else", () => {
    expect(toHex(fromHex("00ff10"))).toBe("00ff10");
    expect(() => fromHex("0g")).toThrow();
    expect(() => fromHex("ABC")).toThrow();
  });

  test("the signed text names Brot and its version, so it is never mistaken for another site's", () => {
    expect(ANONYMOUS_MESSAGE).toContain("brot.markets");
    expect(ANONYMOUS_MESSAGE).toContain("Version: 1");
  });
});

describe("the exit-fee estimate", () => {
  test("equals the Cloak SDK's fee on every amount the page allows", () => {
    for (const lamports of [10_000_000n, 12_345_678n, 50_000_000n, 99_999_999n, 100_000_000n, 1_000_000_000n]) {
      expect(estimateExitFee(lamports)).toBe(calculateFeeBigint(lamports));
    }
  });
});
