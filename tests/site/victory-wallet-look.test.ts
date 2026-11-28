/**
 * Purpose: the site-wide win look and a closed pot page's Victory box share one reader and one listing of the wallet's newest signatures
 *          (Sprint 52's fix round, privacy L1): the wallet is listed once however many surfaces ask within a short while, a later look lists
 *          again, and another wallet gets its own reader (the old one's reads stop). The wallet is never in anything but the request body.
 *          Filter: `bun test tests/ -t "the wallet's shared look"`.
 *          Sprint 53 (red team L8): the last surface to let go of the look aborts its reads and forgets the wallet's reader, and a failed
 *          listing is not kept for `LISTED_MS`.
 * Version: 0.2.0
 * Sprint:  52 (lane qw, fix round); 53
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { forgetLook, holdLook, LISTED_MS, listedFor, readerFor } from "../../app/features/victory/wallet-look";
import { ADDR, OTHER } from "./pot-list-fixtures";

function recording() {
  const calls: string[] = [];
  const rpc = {
    getSignaturesForAddress: (wallet: string, config: { limit: number }) => ({
      send: async () => {
        calls.push(`${wallet}:${config.limit}`);
        return [];
      },
    }),
  };
  return { rpc: rpc as never, calls };
}

describe("the wallet's shared look", () => {
  test("two surfaces list the wallet once; a later look lists again; another wallet has its own reader", async () => {
    forgetLook();
    const { rpc, calls } = recording();
    let aborted = 0;
    const first = readerFor(ADDR, (signal) => {
      signal.addEventListener("abort", () => aborted++);
      return rpc;
    });
    // The site-wide look and the pot page's box ask for the reader and the listing in turn.
    expect(readerFor(ADDR)).toBe(first);
    const t0 = 1_000_000;
    await listedFor(ADDR, t0)();
    await listedFor(ADDR, t0 + 5_000)();
    expect(calls).toEqual([`${ADDR}:20`]);
    await listedFor(ADDR, t0 + LISTED_MS + 1)();
    expect(calls).toHaveLength(2);
    // Another wallet replaces the reader, and the first one's reads are aborted.
    expect(readerFor(OTHER, () => ({ ...(rpc as object) }) as never)).not.toBe(first);
    expect(aborted).toBe(1);
    forgetLook();
  });

  test("the last surface to let go aborts the wallet's reads and forgets its reader; an earlier one does not", () => {
    forgetLook();
    const { rpc } = recording();
    let aborted = 0;
    const make = (signal: AbortSignal) => {
      signal.addEventListener("abort", () => aborted++);
      return rpc;
    };
    // The site-wide look and a closed pot page's box both hold the wallet's look.
    const letGoWatch = holdLook(ADDR, make);
    const first = readerFor(ADDR);
    const letGoBox = holdLook(ADDR);
    letGoBox();
    letGoBox(); // letting go twice counts once
    expect(aborted).toBe(0);
    expect(readerFor(ADDR)).toBe(first);
    letGoWatch();
    expect(aborted).toBe(1);
    // Forgotten: the wallet's next look builds a new reader.
    const again = readerFor(ADDR, () => ({ ...(rpc as object) }) as never);
    expect(again).not.toBe(first);
    forgetLook();
  });

  test("a surface that lets go after another wallet replaced the look does not touch the new wallet's reader", () => {
    forgetLook();
    const { rpc } = recording();
    let aborted = 0;
    const letGoOld = holdLook(ADDR, (signal) => {
      signal.addEventListener("abort", () => aborted++);
      return rpc;
    });
    const second = readerFor(OTHER, () => ({ ...(rpc as object) }) as never);
    const letGoNew = holdLook(OTHER);
    expect(aborted).toBe(1);
    letGoOld();
    expect(readerFor(OTHER)).toBe(second);
    letGoNew();
    forgetLook();
  });

  test("a failed listing is not kept: the next look asks again at once", async () => {
    forgetLook();
    let n = 0;
    const rpc = {
      getSignaturesForAddress: () => ({
        send: async () => {
          n++;
          if (n === 1) throw new Error("429");
          return [];
        },
      }),
    };
    readerFor(ADDR, () => rpc as never);
    const t0 = 2_000_000;
    await expect(listedFor(ADDR, t0)()).rejects.toThrow("429");
    // Two seconds later, inside LISTED_MS: a kept failure would answer the same refusal and the wallet's win box would stay empty.
    expect(await listedFor(ADDR, t0 + 2_000)()).toEqual([]);
    expect(n).toBe(2);
    // A listing that worked is still kept.
    await listedFor(ADDR, t0 + 3_000)();
    expect(n).toBe(2);
    forgetLook();
  });

  test("the site-wide look and the pot page's box both hold the look and let go of it when their effect ends", () => {
    for (const file of ["win-watch.tsx", "pot-win-box.tsx"]) {
      const source = readFileSync(new URL(`../../app/features/victory/${file}`, import.meta.url), "utf8");
      expect(source).toContain("holdLook(wallet)");
      expect(source).toMatch(/return \(\) => \{[\s\S]*letGo\(\);[\s\S]*\};/);
    }
  });
});
