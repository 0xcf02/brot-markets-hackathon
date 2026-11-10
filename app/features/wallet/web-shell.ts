/**
 * Purpose: the wallets the site lists, by where it runs. On Android, in Chrome as inside the Android app (the Solana
 *          Mobile web shell, a WebView), only the Mobile Wallet Adapter connects, and it reaches the wallet apps on the
 *          phone (the Seeker's Seed Vault, Solflare, Phantom). There Solflare's adapter has no app to hand off to and
 *          opens connect.solflare.com in a full-screen iframe, which the site's policy refuses (no frame-src, so
 *          default-src 'self'): Chrome shows "This content is blocked" over the page. Phantom's only links to an
 *          install. So the two are left out on Android. On an iPhone Solflare's adapter opens the Solflare app
 *          instead, and everywhere it opens on the site's network, since without one its SDK opens on mainnet-beta.
 * Version: 0.2.0 (Android in any browser, after "This content is blocked" on a Seeker's Chrome, 2026-11-09)
 * Sprint:  the Solana Mobile submission (2026-10-15), after a tester's connect opened Solflare on mainnet-beta
 */
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";

/** What the shell appends to the WebView's user agent; `@solana-mobile/wallet-standard-mobile` 0.6 registers MWA
 *  inside a WebView only when it reads the same marker. */
export const WEB_SHELL_MARKER = "Solana Mobile Web Shell";

export const isWebShell = (userAgent: string) => userAgent.includes(WEB_SHELL_MARKER);

/** Android in any browser; Chrome's reduced user agent still names it ("Linux; Android 10; K"). A tablet that asks for
 *  the desktop site sends a desktop user agent and keeps the desktop list. */
export const isAndroid = (userAgent: string) => /\bAndroid\b/.test(userAgent);

/** Whether the site lists only the Mobile Wallet Adapter (and the anonymous mode's campaign wallet): on Android, in a
 *  browser or inside the Android app. Wallets that register through the Wallet Standard are discovered as anywhere. */
export const mwaOnly = (userAgent: string) => isWebShell(userAgent) || isAndroid(userAgent);

/** Solflare's network for the site's cluster. Devnet and the local cluster (Solflare has no local network) open on
 *  devnet, and so does an unknown name, as the site's own cluster setting defaults to devnet (lib/config.ts). */
export function solflareNetworkOf(cluster: string): WalletAdapterNetwork {
  if (cluster === "mainnet-beta") return WalletAdapterNetwork.Mainnet;
  if (cluster === "testnet") return WalletAdapterNetwork.Testnet;
  return WalletAdapterNetwork.Devnet;
}
