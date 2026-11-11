/**
 * Purpose: Solflare, on the desktop, only through its browser extension. Without the extension Solflare's adapter is
 *          "Loadable" and its connect opens connect.solflare.com in a full-screen iframe, which the site's policy
 *          refuses (no frame-src, so default-src 'self'): Chrome shows "This content is blocked" over the page, and
 *          once Solflare was picked the reconnect after every page load opened it again (Ronaldo, Chrome on Windows,
 *          2026-11-09). So without the extension Solflare reads as not installed, as Phantom does: a greyed row in the
 *          list, and nothing to reconnect. With the extension it registers through the Wallet Standard and that wallet
 *          replaces this adapter (same name). On an iPhone the adapter opens the Solflare app instead of the iframe, so
 *          there it stays as it is; Android lists only the Mobile Wallet Adapter (web-shell.ts).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09, testing v5.brot.markets)
 */
import { WalletReadyState, isIosAndRedirectable } from "@solana/wallet-adapter-base";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";

/** Solflare's readiness as the site lists it: "Loadable" (the iframe) reads as not installed, unless the adapter
 *  would open the Solflare app on an iPhone (`iosRedirect`, wallet-adapter-base's own test). */
export function solflareReadiness(state: WalletReadyState, iosRedirect: boolean): WalletReadyState {
  return state === WalletReadyState.Loadable && !iosRedirect ? WalletReadyState.NotDetected : state;
}

/** Solflare's adapter, with its readiness read through `solflareReadiness`. The list and the reconnect read it from
 *  here at first; the adapter's later change (the extension found) is "Installed", which passes unchanged. */
export class SolflareExtensionOnly extends SolflareWalletAdapter {
  override get readyState(): WalletReadyState {
    return solflareReadiness(super.readyState, typeof navigator !== "undefined" && isIosAndRedirectable());
  }
}
