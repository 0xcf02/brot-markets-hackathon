/**
 * Purpose: the site-wide win look and a closed pot page's Victory box share one reader and one listing of the wallet's newest signatures
 *          (Sprint 52's fix round, privacy L1): the wallet is listed once however many surfaces ask within a short while, a later look lists
 *          again, and another wallet gets its own reader (the old one's reads stop). The wallet is never in anything but the request body.
 *          Filter: `bun test tests/ -t "the wallet's shared look"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";

import { forgetLook, LISTED_MS, listedFor, readerFor } from "../../app/features/victory/wallet-look";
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
});
