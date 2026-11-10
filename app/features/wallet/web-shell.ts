/**
 * Purpose: the wallets the site lists, by where it runs. Inside the Android app (the Solana Mobile web shell, a
 *          WebView) only the Mobile Wallet Adapter connects, and it reaches the wallet apps on the phone (the Seeker's
 *          Seed Vault, Solflare, Phantom). In a browser on Android, MWA connects too, and Phantom and Solflare are listed
 *          again (Ronaldo, 2026-11-09): neither can connect from the browser itself (Solflare's adapter would open its
 *          refused iframe, "This content is blocked", so it reads as not installed: solflare-extension-only.ts), so a
 *          tap opens the page inside that wallet's app, where it connects (open-in-wallet.ts). On an iPhone Solflare's
 *          adapter opens the Solflare app instead, and everywhere it opens on the site's network, since without one its
 *          SDK opens on mainnet-beta.
 * Version: 0.3.0 (Phantom and Solflare back in Android browsers, opening their apps; 0.2.0, MWA only on Android in any
 *          browser, after "This content is blocked" on a Seeker's Chrome, 2026-11-09)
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

/** Whether the site lists only the Mobile Wallet Adapter (and the anonymous mode's campaign wallet): inside the Android
 *  app, whose WebView would keep a wallet's link to itself. Wallets that register through the Wallet Standard are
 *  discovered as anywhere. */
export const mwaOnly = (userAgent: string) => isWebShell(userAgent);

/** Whether a missing Phantom or Solflare row opens the page inside that wallet's app: in a browser on Android, where
 *  neither connects from the browser itself (open-in-wallet.ts). */
export const opensWalletApps = (userAgent: string) => isAndroid(userAgent) && !isWebShell(userAgent);

/** Solflare's network for the site's cluster. Devnet and the local cluster (Solflare has no local network) open on
 *  devnet, and so does an unknown name, as the site's own cluster setting defaults to devnet (lib/config.ts). */
export function solflareNetworkOf(cluster: string): WalletAdapterNetwork {
  if (cluster === "mainnet-beta") return WalletAdapterNetwork.Mainnet;
  if (cluster === "testnet") return WalletAdapterNetwork.Testnet;
  return WalletAdapterNetwork.Devnet;
}
