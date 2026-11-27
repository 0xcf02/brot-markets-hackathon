/**
 * Purpose: brot-rpc keeps a Pyth price account for `RELAY_PRICE_CACHE_MS` (15 s by default), not the 1.5 s of the
 *          other readers' accounts. Each open home page reads its feed every 3 s, and devnet's feeds are rewritten every
 *          75–90 s, so every visitor shares one upstream read per window. A mixed answer keeps the short life, and the
 *          program's own accounts are still never cached.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18)
 */
import { describe, expect, test } from "bun:test";

import { ACCOUNT_TAG, PROGRAM_ID, PYTH_RECEIVER_ID, SPL_TOKEN_PROGRAM_ID } from "@brot/sdk/read";

import { ADDR, account, setup } from "./kit";

const B64 = { encoding: "base64" };
const PRICE = "7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE";
const CAMPAIGN = "Campaign11111111111111111111111111111111111";

function relayWith(env: Record<string, string> = {}) {
  const values: Record<string, unknown> = {
    [PRICE]: account(PYTH_RECEIVER_ID),
    [ADDR]: account(SPL_TOKEN_PROGRAM_ID),
    [CAMPAIGN]: account(PROGRAM_ID, ACCOUNT_TAG.campaign),
  };
  const r = setup({
    env,
    answer: (c) => {
      const keys = c.params[0];
      const value = Array.isArray(keys)
        ? keys.map((k) => values[k as string] ?? null)
        : (values[keys as string] ?? null);
      return { result: { context: { slot: 1 }, value } };
    },
  });
  const upstreamCalls = async (method: string, params: unknown[]) => {
    const before = r.calls.length;
    await r.call(method, params);
    return r.calls.length - before;
  };
  return { r, upstreamCalls };
}

describe("brot-rpc's cache of Pyth price accounts", () => {
  test("a price account is served from the cache for 15 s, then read again", async () => {
    const { r, upstreamCalls } = relayWith();
    expect(r.config.priceCacheMs).toBe(15_000);
    expect(await upstreamCalls("getAccountInfo", [PRICE, B64])).toBe(1);
    for (let s = 0; s < 4; s++) {
      r.clock.now += 3_000; // the home page's 3 s read
      expect(await upstreamCalls("getAccountInfo", [PRICE, B64])).toBe(0);
    }
    r.clock.now += 3_001;
    expect(await upstreamCalls("getAccountInfo", [PRICE, B64])).toBe(1);
  });

  test("a list of price accounts keeps the long life; one mixed with another reader's account keeps the short one", async () => {
    const { r, upstreamCalls } = relayWith();
    expect(await upstreamCalls("getMultipleAccounts", [[PRICE, PRICE], B64])).toBe(1);
    expect(await upstreamCalls("getMultipleAccounts", [[PRICE, ADDR], B64])).toBe(1);
    r.clock.now += 2_000;
    expect(await upstreamCalls("getMultipleAccounts", [[PRICE, PRICE], B64])).toBe(0);
    expect(await upstreamCalls("getMultipleAccounts", [[PRICE, ADDR], B64])).toBe(1);
  });

  test("the program's own accounts are still never cached, alone or beside a price", async () => {
    const { upstreamCalls } = relayWith();
    for (const params of [
      [CAMPAIGN, B64],
      [[PRICE, CAMPAIGN], B64],
    ] as const) {
      const method = Array.isArray(params[0]) ? "getMultipleAccounts" : "getAccountInfo";
      expect(await upstreamCalls(method, [...params])).toBe(1);
      expect(await upstreamCalls(method, [...params])).toBe(1);
    }
  });

  test("RELAY_PRICE_CACHE_MS sets the window", async () => {
    const { r, upstreamCalls } = relayWith({ RELAY_PRICE_CACHE_MS: "5000" });
    expect(await upstreamCalls("getAccountInfo", [PRICE, B64])).toBe(1);
    r.clock.now += 5_001;
    expect(await upstreamCalls("getAccountInfo", [PRICE, B64])).toBe(1);
  });
});
