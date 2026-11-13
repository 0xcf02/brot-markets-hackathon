/**
 * Purpose: the logos of the Pyth feeds' assets (the founder's ask of 2026-11-12: the asset tiles of /open with their
 *          icons). A feed names no mint, so the icon service (icon-url.ts) has nothing to read: these are files of
 *          ours, `app/public/img/tokens/<ticker>.png`, 64 px, downloaded once and redrawn, each with its source and
 *          hash in that folder's SOURCES.md. Served from the site's own origin (`img-src 'self'`), never from the
 *          token's host. A base ticker without a file keeps the letter disc. Since 2026-11-13 each also has a large
 *          picture, `app/public/img/token-marks/<ticker>.webp`, 384 px, for a card's mark (that folder's SOURCES.md).
 *          Pure.
 * Version: 0.2.0 (the large pictures; 0.1.0, the 64 px logos)
 * Sprint:  outside the roadmap, 2026-11-12 (the /open redesign's icons); 2026-11-13 (the card's mark)
 */

/** The base tickers (Pyth's, upper case) with a logo file. */
export const FEED_ICONS: readonly string[] = [
  "BONK",
  "BTC",
  "ETH",
  "FARTCOIN",
  "INF",
  "JITOSOL",
  "JLP",
  "JUP",
  "MSOL",
  "PUMP",
  "PYTH",
  "SOL",
  "USDC",
  "USDT",
  "WBTC",
  "WIF",
  "XAU",
];

/** The logo's path for a feed's base ticker (`"BTC"`, `"btc"`), or null when there is none. */
export function feedIconUrl(ticker: string | null): string | null {
  const t = (ticker ?? "").toUpperCase();
  return FEED_ICONS.includes(t) ? `/img/tokens/${t.toLowerCase()}.png` : null;
}

/** The large logo (384 px) for a feed's base ticker, for a card's mark, or null when there is none. */
export function feedMarkUrl(ticker: string | null): string | null {
  const t = (ticker ?? "").toUpperCase();
  return FEED_ICONS.includes(t) ? `/img/token-marks/${t.toLowerCase()}.webp` : null;
}
