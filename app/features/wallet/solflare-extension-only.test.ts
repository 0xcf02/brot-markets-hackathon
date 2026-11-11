/**
 * Purpose: Solflare without its extension reads as not installed on the desktop, so the site never opens its blocked
 *          iframe ("This content is blocked") nor reconnects to it after a page load; with the extension, and on an
 *          iPhone where the adapter opens the Solflare app, nothing changes.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09)
 */
import { describe, expect, test } from "bun:test";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { SolflareWalletName } from "@solana/wallet-adapter-solflare";
import { SolflareExtensionOnly, solflareReadiness } from "./solflare-extension-only";

describe("Solflare's readiness as the site lists it", () => {
  test("without the extension (the iframe) on a desktop: not installed", () => {
    expect(solflareReadiness(WalletReadyState.Loadable, false)).toBe(WalletReadyState.NotDetected);
  });

  test("with the extension: installed, unchanged", () => {
    expect(solflareReadiness(WalletReadyState.Installed, false)).toBe(WalletReadyState.Installed);
    expect(solflareReadiness(WalletReadyState.Installed, true)).toBe(WalletReadyState.Installed);
  });

  test("on an iPhone, where the adapter opens the Solflare app: still ready", () => {
    expect(solflareReadiness(WalletReadyState.Loadable, true)).toBe(WalletReadyState.Loadable);
  });

  test("without a browser (the server's render): unsupported, unchanged", () => {
    expect(solflareReadiness(WalletReadyState.Unsupported, false)).toBe(WalletReadyState.Unsupported);
    expect(new SolflareExtensionOnly().readyState).toBe(WalletReadyState.Unsupported);
  });

  test("keeps Solflare's name, so the extension's Wallet Standard wallet replaces it", () => {
    expect(new SolflareExtensionOnly().name).toBe(SolflareWalletName);
    expect(String(SolflareWalletName)).toBe("Solflare");
  });
});
