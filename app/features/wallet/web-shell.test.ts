/**
 * Purpose: the Android app's WebView is told apart by the marker the web shell appends to its user agent; the app
 *          lists only the Mobile Wallet Adapter; in a browser on Android, Phantom and Solflare are listed and open the
 *          page inside their apps, and so do tablets in desktop mode, told from a computer by their touch screen;
 *          iPhones and desktops keep Phantom and Solflare as they were; Solflare opens on the site's network (never
 *          mainnet-beta for the devnet site, as a tester's connect did).
 * Version: 0.4.0 (tablets in desktop mode, 2026-11-10; 0.3.0, Phantom and Solflare back in Android browsers; 0.2.0,
 *          only MWA on Android)
 * Sprint:  the Solana Mobile submission (2026-10-15)
 */
import { describe, expect, test } from "bun:test";
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import {
  desktopModeTablet,
  isWebShell,
  mwaOnly,
  opensWalletApps,
  solflareNetworkOf,
  WEB_SHELL_MARKER,
} from "./web-shell";

const WEBVIEW =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 " +
  "Chrome/129.0.6668.100 Mobile Safari/537.36";
const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36";
// Chrome's reduced user agent, which names no device or Android version.
const CHROME_ANDROID_REDUCED =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 " +
  "Mobile/15E148 Safari/604.1";
const DESKTOP_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
// Chrome on a Galaxy Tab S10 FE+, "Desktop site" unticked (Ronaldo, 2026-11-10): the same string as Chrome on Linux.
const TABLET_DESKTOP_MODE =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36";
const MAC_OR_IPAD_DESKTOP_MODE =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15";
const CHROMEBOOK =
  "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

describe("the Android app's WebView", () => {
  test("is the web shell when the shell's marker ends the user agent", () => {
    expect(isWebShell(`${WEBVIEW} ${WEB_SHELL_MARKER}`)).toBe(true);
  });

  test("Chrome on Android and a plain WebView are not the shell", () => {
    expect(isWebShell(CHROME_ANDROID)).toBe(false);
    expect(isWebShell(WEBVIEW)).toBe(false);
  });
});

describe("only the Mobile Wallet Adapter", () => {
  test("inside the Android app", () => {
    expect(mwaOnly(`${WEBVIEW} ${WEB_SHELL_MARKER}`)).toBe(true);
  });

  test("never in a browser, Android's included, nor on the server: Phantom and Solflare stay listed", () => {
    expect(mwaOnly(CHROME_ANDROID)).toBe(false);
    expect(mwaOnly(CHROME_ANDROID_REDUCED)).toBe(false);
    expect(mwaOnly(IPHONE_SAFARI)).toBe(false);
    expect(mwaOnly(DESKTOP_CHROME)).toBe(false);
    expect(mwaOnly("Node.js/24")).toBe(false);
  });
});

describe("Phantom and Solflare open their apps", () => {
  test("in a browser on Android, with the reduced user agent too", () => {
    expect(opensWalletApps(CHROME_ANDROID)).toBe(true);
    expect(opensWalletApps(CHROME_ANDROID_REDUCED)).toBe(true);
  });

  test("on a tablet in desktop mode: a Linux or Mac user agent with a touch screen", () => {
    expect(desktopModeTablet(TABLET_DESKTOP_MODE, 10)).toBe(true);
    expect(opensWalletApps(TABLET_DESKTOP_MODE, 10)).toBe(true);
    expect(opensWalletApps(MAC_OR_IPAD_DESKTOP_MODE, 5)).toBe(true);
  });

  test("not on a Linux computer or a Mac without touch, nor on a Chromebook or Windows with touch", () => {
    expect(opensWalletApps(TABLET_DESKTOP_MODE, 0)).toBe(false);
    expect(opensWalletApps(MAC_OR_IPAD_DESKTOP_MODE, 0)).toBe(false);
    expect(opensWalletApps(CHROMEBOOK, 10)).toBe(false);
    expect(opensWalletApps(DESKTOP_CHROME, 10)).toBe(false);
  });

  test("not inside the Android app, on an iPhone, a desktop or the server", () => {
    expect(opensWalletApps(`${WEBVIEW} ${WEB_SHELL_MARKER}`)).toBe(false);
    expect(opensWalletApps(IPHONE_SAFARI)).toBe(false);
    expect(opensWalletApps(DESKTOP_CHROME)).toBe(false);
    expect(opensWalletApps("Node.js/24")).toBe(false);
  });
});

describe("Solflare's network", () => {
  test("follows the site's cluster", () => {
    expect(solflareNetworkOf("devnet")).toBe(WalletAdapterNetwork.Devnet);
    expect(solflareNetworkOf("testnet")).toBe(WalletAdapterNetwork.Testnet);
    expect(solflareNetworkOf("mainnet-beta")).toBe(WalletAdapterNetwork.Mainnet);
  });

  test("the local cluster and an unknown name open on devnet, never mainnet-beta", () => {
    expect(solflareNetworkOf("local")).toBe(WalletAdapterNetwork.Devnet);
    expect(solflareNetworkOf("mainnet")).toBe(WalletAdapterNetwork.Devnet);
  });
});
