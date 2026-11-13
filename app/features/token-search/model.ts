/**
 * Purpose: what the token search lists (Sprint 43 §7.4), pure, so the box and the tests share it: a pool token, one
 *          per base mint with its ticker as a screen may print it (the SDK's `tickerOf`), its pools deepest first, its
 *          24-hour volume and opening time, and whether a pool clears the liquidity floor (answer 4); or a Pyth price
 *          feed on the program's list. A ticker is not an identity: every token that matches is listed with how many
 *          share its ticker (the feeds' tickers counted too), and the creator picks by the mint.
 *          Since 0.3.0 a token may also come from the live list (live.ts): its activity counted in swaps, and why it
 *          cannot be opened.
 * Version: 0.3.0 (the live list's fields; 0.2.0, the feeds, the volume and the opening time for the tabs)
 * Sprint:  43 (finding a token by its ticker), prototype
 */
import { tickerOf } from "@brot/sdk/read";

/** Answer 4, revised 2026-11-06: US$50,000 of liquidity, both sides (slot 0's default; the admin can move it). */
export const FLOOR_USD = 50_000;
/** At most 20 results (§7.4). */
export const MAX_HITS = 20;
/** Tokens an empty box shows on the first tab: the deepest. */
export const FIRST_LOOK = 8;

export type Tag = "meme" | "bluechip" | "rwa" | "perp";
export type Quote = "SOL" | "USDC";
export type Pool = { address: string; quote: Quote; usd: number };
export type Token = {
  type: "pool";
  mint: string;
  ticker: string | null;
  name: string | null;
  pools: Pool[];
  usd: number;
  vol24: number;
  /** The live list's activity: entries in its pools' records over the last 24 hours (absent in the sample). */
  swaps24?: number;
  /** The live list's reason it cannot be opened, in a few words (absent in the sample). */
  why?: string | null;
  /** Unix seconds: when its oldest pool opened. */
  opened: number;
  openable: boolean;
  sameTicker: number;
  tags: Tag[];
};
/** `price`: the feed's price now in US$, when the opening box has read it (null when it cannot back a campaign). */
export type Feed = { type: "feed"; id: string; pair: string; ticker: string; tags: Tag[]; price?: number | null };
export type Asset = Token | Feed;

export type PoolRow = [
  mint: string,
  ticker: string,
  name: string,
  pool: string,
  quote: Quote,
  usd: number,
  vol24: number,
  opened: number,
];

const printableName = (raw: string): string | null => {
  const text = raw.trim();
  return text && /^[\x20-\x7e]{1,40}$/.test(text) ? text : null;
};

/** A launchpad's vanity mark at the end of a mint (pump.fun's "pump", letsbonk.fun's "bonk"): the example meme tag. */
export const launchpadMint = (mint: string): boolean => mint.endsWith("pump") || mint.endsWith("bonk");

/** Pools to tokens, deepest first; `otherTickers` (the feeds') count towards a shared ticker. */
export function tokensOf(rows: readonly PoolRow[], otherTickers: readonly string[] = []): Token[] {
  const byMint = new Map<string, Token>();
  for (const [mint, ticker, name, pool, quote, usd, vol24, opened] of rows) {
    const token: Token = byMint.get(mint) ?? {
      type: "pool",
      mint,
      ticker: tickerOf(new TextEncoder().encode(ticker)),
      name: printableName(name),
      pools: [],
      usd: 0,
      vol24: 0,
      opened,
      openable: false,
      sameTicker: 1,
      tags: launchpadMint(mint) ? ["meme"] : [],
    };
    token.pools.push({ address: pool, quote, usd });
    token.vol24 += vol24;
    token.opened = Math.min(token.opened, opened);
    byMint.set(mint, token);
  }
  const tokens = [...byMint.values()];
  const counts = new Map<string, number>();
  const count = (ticker: string) => counts.set(ticker.toUpperCase(), (counts.get(ticker.toUpperCase()) ?? 0) + 1);
  otherTickers.forEach(count);
  for (const t of tokens) {
    t.pools.sort((a, b) => b.usd - a.usd);
    t.usd = t.pools[0].usd;
    t.openable = t.usd >= FLOOR_USD;
    if (t.ticker) count(t.ticker);
  }
  for (const t of tokens) t.sameTicker = t.ticker ? (counts.get(t.ticker.toUpperCase()) ?? 1) : 1;
  return tokens.sort((a, b) => b.usd - a.usd);
}

/** 0 an exact ticker, 1 a ticker that starts so, 2 a ticker or a name that contains it; null no match. */
export function rank(a: Asset, q: string): number | null {
  const ticker = a.ticker?.toLowerCase() ?? "";
  const name = (a.type === "pool" ? a.name : a.pair)?.toLowerCase() ?? "";
  if (ticker === q) return 0;
  if (ticker.startsWith(q)) return 1;
  if (ticker.includes(q) || name.includes(q)) return 2;
  return null;
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
/** "$3.5M", "$741.6K", "$50.9K". */
export const usdShort = (usd: number): string => `$${compact.format(usd)}`;

/** A feed's price: two decimals from $1, four significant digits below ("$71,504.53", "$0.000002679"). */
export function priceText(usd: number): string {
  const digits = usd >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 };
  return `$${usd.toLocaleString("en-US", digits)}`;
}

/** "today", "1 day ago", "12 days ago". */
export function ageText(opened: number, now: number): string {
  const days = Math.floor((now - opened) / 86_400);
  return days <= 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
}
