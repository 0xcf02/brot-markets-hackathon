/**
 * Purpose: in a browser on Android, the Phantom and Solflare rows open the current page inside the wallet's app, by
 *          the wallets' documented "browse" deeplinks, with the page and the site URL-encoded; any other wallet has no
 *          such link.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09)
 */
import { describe, expect, test } from "bun:test";
import { openInWalletLink } from "./open-in-wallet";

const page = { href: "https://v5.brot.markets/c/abc?ref=x#join", origin: "https://v5.brot.markets" };

describe("the link that opens the page inside a wallet's app", () => {
  test("Phantom: its browse deeplink, the page and the site URL-encoded", () => {
    expect(openInWalletLink("Phantom", page)).toBe(
      "https://phantom.com/ul/browse/https%3A%2F%2Fv5.brot.markets%2Fc%2Fabc%3Fref%3Dx%23join?ref=https%3A%2F%2Fv5.brot.markets",
    );
  });

  test("Solflare: its v1 browse deeplink, the same way", () => {
    expect(openInWalletLink("Solflare", page)).toBe(
      "https://solflare.com/ul/v1/browse/https%3A%2F%2Fv5.brot.markets%2Fc%2Fabc%3Fref%3Dx%23join?ref=https%3A%2F%2Fv5.brot.markets",
    );
  });

  test("no link for any other wallet, nor for a name that is an object's own key", () => {
    expect(openInWalletLink("Mobile Wallet Adapter", page)).toBeNull();
    expect(openInWalletLink("Backpack", page)).toBeNull();
    expect(openInWalletLink("constructor", page)).toBeNull();
  });
});
