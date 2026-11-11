/**
 * Purpose: the wallets the site lists, by where it runs. Inside the Android app (the Solana Mobile web shell, a
 *          WebView) only the Mobile Wallet Adapter connects, and it reaches the wallet apps on the phone (the Seeker's
 *          Seed Vault, Solflare, Phantom). In a browser on Android, MWA connects too, and Phantom and Solflare are listed
 *          again (Ronaldo, 2026-11-09): neither can connect from the browser itself (Solflare's adapter would open its
 *          refused iframe, "This content is blocked", so it reads as not installed: solflare-extension-only.ts), so a
 *          tap opens the page inside that wallet's app, where it connects (open-in-wallet.ts). So do tablets that ask
 *          for the desktop site, told from a computer by their touch screen. On an iPhone Solflare's adapter opens the
 *          Solflare app instead, and everywhere it opens on the site's network, since without one its SDK opens on
 *          mainnet-beta.
 * Version: 0.4.0 (tablets in desktop mode open the wallets' apps too; 0.3.0, Phantom and Solflare back in Android
 *          browsers; 0.2.0, MWA only on Android in any browser, after "This content is blocked" on a Seeker's Chrome)
 * Sprint:  the Solana Mobile submission (2026-10-15), after a tester's connect opened Solflare on mainnet-beta
 */
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";

/** What the shell appends to the WebView's user agent; `@solana-mobile/wallet-standard-mobile` 0.6 registers MWA
 *  inside a WebView only when it reads the same marker. */
export const WEB_SHELL_MARKER = "Solana Mobile Web Shell";

export const isWebShell = (userAgent: string) => userAgent.includes(WEB_SHELL_MARKER);

/** Android in any browser; Chrome's reduced user agent still names it ("Linux; Android 10; K"). A tablet that asks for
 *  the desktop site sends a desktop user agent instead (`desktopModeTablet`). */
export const isAndroid = (userAgent: string) => /\bAndroid\b/.test(userAgent);

/** A tablet that asks for the desktop site, which only its touch screen tells from a computer: Chrome on a large
 *  Android tablet sends "X11; Linux x86_64" even with "Desktop site" unticked (a Galaxy Tab S10 FE+, Chrome 156,
 *  2026-11-10), and an iPad's Safari sends "Macintosh" (a Mac reports no touch points). A Linux laptop with a touch
 *  screen reads as one too; there "Open in the app" opens the wallet's website. MWA stays unavailable in this mode:
 *  its library connects only when the user agent says Android. */
export const desktopModeTablet = (userAgent: string, touchPoints: number) =>
  (touchPoints > 0 && /\(X11; Linux /.test(userAgent)) || (touchPoints > 1 && /\bMacintosh\b/.test(userAgent));

/** Whether the site lists only the Mobile Wallet Adapter (and the anonymous mode's campaign wallet): inside the Android
 *  app, whose WebView would keep a wallet's link to itself. Wallets that register through the Wallet Standard are
 *  discovered as anywhere. */
export const mwaOnly = (userAgent: string) => isWebShell(userAgent);

/** Whether a missing Phantom or Solflare row opens the page inside that wallet's app: in a browser on Android, where
 *  neither connects from the browser itself, and on a tablet in desktop mode (open-in-wallet.ts). `touchPoints` is
 *  `navigator.maxTouchPoints`. */
export const opensWalletApps = (userAgent: string, touchPoints = 0) =>
  (isAndroid(userAgent) && !isWebShell(userAgent)) || desktopModeTablet(userAgent, touchPoints);

/** Solflare's network for the site's cluster. Devnet and the local cluster (Solflare has no local network) open on
 *  devnet, and so does an unknown name, as the site's own cluster setting defaults to devnet (lib/config.ts). */
export function solflareNetworkOf(cluster: string): WalletAdapterNetwork {
  if (cluster === "mainnet-beta") return WalletAdapterNetwork.Mainnet;
  if (cluster === "testnet") return WalletAdapterNetwork.Testnet;
  return WalletAdapterNetwork.Devnet;
}
