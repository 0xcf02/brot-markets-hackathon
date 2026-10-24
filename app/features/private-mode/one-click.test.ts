/**
 * Purpose: the Zcash exit's 1Click client, offline: only a mainnet unified address passes (a t-address is refused),
 *          the quote asks SOL into ZEC with the campaign wallet as the refund address, and a quote is refused when it
 *          names no Solana deposit address or another amount than the one asked. fetch is stubbed; nothing is sent.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import { afterEach, describe, expect, test } from "bun:test";

import { checkUnifiedAddress, quoteRequest, quoteSolToZec, swapStatus } from "./one-click";

// ZIP-316 test vector (zcash-test-vectors, unified_address.json): a mainnet unified address with an Orchard receiver.
const UNIFIED =
  "u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx";
const CAMPAIGN = "6gniagh6HhAHzSLbB6dQeagYdUhHzVy2iLeFhBPsdtiV";
const DEPOSIT = "H5YVQRBj8Ypz9reJPViKtiM1EHuUE1NFpQ2hKYAdsF1b";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
function answer(body: unknown, status = 200) {
  const asked: { url: string; body?: unknown }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    asked.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return asked;
}
const quoted = (extra: Record<string, unknown>) => ({
  quote: {
    amountIn: "30000000",
    amountInUsd: "3.19",
    amountOutFormatted: "0.0023",
    amountOutUsd: "2.80",
    timeEstimate: 135,
    ...extra,
  },
});

describe("Zcash exit through 1Click", () => {
  test("a unified address passes; a transparent or malformed one is refused", () => {
    expect(checkUnifiedAddress(` ${UNIFIED.toUpperCase()} `)).toBe(UNIFIED);
    expect(() => checkUnifiedAddress("t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs")).toThrow("transparent");
    expect(() => checkUnifiedAddress("u1short")).toThrow("unified address");
    expect(() => checkUnifiedAddress(UNIFIED.replace("q", "b"))).toThrow("unified address");
  });

  test("the request swaps SOL into ZEC, refunded to the campaign wallet", () => {
    const request = quoteRequest(30_000_000n, UNIFIED, CAMPAIGN, false);
    expect(request).toMatchObject({
      dry: false,
      amount: "30000000",
      originAsset: "nep141:sol.omft.near",
      destinationAsset: "nep141:zec.omft.near",
      recipient: UNIFIED,
      refundTo: CAMPAIGN,
    });
    expect(() => quoteRequest(1n, UNIFIED, "not-an-address", false)).toThrow("refund address");
  });

  test("a quote gives the deposit address the SOL goes to", async () => {
    const asked = answer(quoted({ depositAddress: DEPOSIT }));
    const quote = await quoteSolToZec(30_000_000n, UNIFIED, CAMPAIGN);
    expect(quote.depositAddress).toBe(DEPOSIT);
    expect(asked[0]?.url).toBe("https://1click.chaindefuser.com/v0/quote");
  });

  test("a quote with no deposit address, or for another amount, is refused", async () => {
    answer(quoted({}));
    await expect(quoteSolToZec(30_000_000n, UNIFIED, CAMPAIGN)).rejects.toThrow("no Solana deposit address");
    answer(quoted({ depositAddress: DEPOSIT, amountIn: "29000000" }));
    await expect(quoteSolToZec(30_000_000n, UNIFIED, CAMPAIGN)).rejects.toThrow("another amount");
    answer({ message: "Amount is too low" }, 400);
    await expect(quoteSolToZec(30_000_000n, UNIFIED, CAMPAIGN)).rejects.toThrow("Amount is too low");
  });

  test("the status carries the Zcash transaction once the swap is done", async () => {
    const link = { hash: "abc", explorerUrl: "https://example.test/tx/abc" };
    answer({ status: "SUCCESS", swapDetails: { destinationChainTxHashes: [link] } });
    expect(await swapStatus(DEPOSIT)).toEqual({ state: "SUCCESS", zcash: [link] });
  });
});
