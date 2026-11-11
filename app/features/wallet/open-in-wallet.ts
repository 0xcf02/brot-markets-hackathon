/**
 * Purpose: the link that opens the site's current page inside a wallet's own app, where the wallet is injected and
 *          connects as on a desktop with its extension. In a browser on Android, Phantom and Solflare cannot connect
 *          from the browser itself, so their rows in "Connect a wallet" are these links (web-shell.ts,
 *          `opensWalletApps`). The wallets' "browse" deeplinks, as their documentation gives them
 *          (docs.phantom.com/phantom-deeplinks/other-methods/browse, docs.solflare.com/solflare/technical/deeplinks/
 *          other-methods/browse, read 2026-11-09): the page and the requesting site, each URL-encoded. They must be
 *          tapped by the person, never opened by script, so the list renders them as links. Without the app installed,
 *          the link opens the wallet's site.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (Ronaldo, 2026-11-09: "podemos voltar com essas duas possibilidades")
 */

const BROWSE: ReadonlyMap<string, string> = new Map([
  ["Phantom", "https://phantom.com/ul/browse/"],
  ["Solflare", "https://solflare.com/ul/v1/browse/"],
]);

/** The deeplink that opens `page` inside the named wallet's app, or null for a wallet without one. */
export function openInWalletLink(walletName: string, page: { href: string; origin: string }): string | null {
  const base = BROWSE.get(walletName);
  return base ? `${base}${encodeURIComponent(page.href)}?ref=${encodeURIComponent(page.origin)}` : null;
}
