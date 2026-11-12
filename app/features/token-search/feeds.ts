/**
 * Purpose: the Pyth price feeds the token search offers beside the pools: in the prototype, the program's mainnet list
 *          (`MAINNET_FEEDS`, the tokens of the sample being mainnet's); in the opening box (`feedsFrom`), the cluster's
 *          list as the box has read it, with each price now. Without the redemption rates (`.RR`, a rate and not a
 *          price), each with its pair, a ticker to search by, and the example tags. The tags are not on-chain
 *          anywhere: who keeps them is the founders' decision, and these are only to fill the tabs.
 * Version: 0.2.0 (the opening box's feeds, gold under RWA; 0.1.0, the prototype)
 * Sprint:  43 (finding a token by its ticker)
 */
import { MAINNET_FEEDS } from "@brot/sdk/read";

import type { Feed, Tag } from "./model";

/** Example tags, by the feed's base symbol. Perpetuals: the three largest assets, as an example. */
const EXAMPLE_TAGS: Record<string, Tag[]> = {
  BTC: ["bluechip", "perp"],
  ETH: ["bluechip", "perp"],
  SOL: ["bluechip", "perp"],
  WBTC: ["bluechip"],
  AAVE: ["bluechip"],
  HYPE: ["bluechip"],
  BONK: ["meme"],
  WIF: ["meme"],
  MEW: ["meme"],
  FARTCOIN: ["meme"],
  TRUMP: ["meme"],
  "NAV.ACRED": ["rwa"],
  "NAV.USCC": ["rwa"],
  "NAV.USTB": ["rwa"],
  "US.GLXY": ["rwa"],
  XAU: ["rwa"],
};

/** "Crypto.NAV.ACRED/USD" or "NAV.ACRED/USD" → { pair: "NAV.ACRED/USD", base: "NAV.ACRED", ticker: "ACRED" }. */
function parts(symbol: string) {
  const pair = symbol.replace(/^(Crypto|Equity|Metal|FX)\./, "");
  const base = pair.split("/")[0];
  return { pair, base, ticker: base.split(".").pop() ?? base };
}

export function feedAssets(): Feed[] {
  return MAINNET_FEEDS.filter(([, symbol]) => !symbol.endsWith(".RR")).map(([id, symbol]) => {
    const { pair, base, ticker } = parts(symbol);
    return { type: "feed", id, pair, ticker, tags: EXAMPLE_TAGS[base] ?? [] };
  });
}

/** The opening box's feeds (`hex`, the symbol as `feedLabel` prints it, the price now when read) as the search lists them. */
export function feedsFrom(sources: readonly { hex: string; symbol: string; price?: number | null }[]): Feed[] {
  return sources
    .filter((f) => !f.symbol.endsWith(".RR"))
    .map((f) => {
      const { pair, base, ticker } = parts(f.symbol);
      return { type: "feed", id: f.hex, pair, ticker, tags: EXAMPLE_TAGS[base] ?? [], price: f.price };
    });
}
