/**
 * Purpose: the words of the token search (Sprint 43 §7.4), in one place: the label, the help, the groups, the
 *          warning when several tokens print one ticker, the picked token's pools, and the prototype's own banner.
 *          Since 0.3.0, the live list's own words (LIVE): the search inside the pool-average opening, and since 0.5.0
 *          the burn's (its mint filled); the box's first search (ASSET, QUESTION, 0.4.0) went with it on 2026-11-13.
 * Version: 0.5.0 (the burn's words, the first search's removed; 0.4.0, the box's first search; 0.3.0, the live list)
 * Sprint:  43 (finding a token by its ticker), prototype; outside the roadmap, 2026-11-13
 */
import { FLOOR_USD, usdShort } from "./model";
import { NEW_DAYS, TRENDING_MIN_USD, type TabId } from "./tabs";

export const SEARCH = {
  label: "Token",
  placeholder: "Search a ticker or a name, or paste a mint or pool address",
  help: "Anyone can copy a ticker and a logo. Pick by the mint address, the token's only identity.",
  deepest: "Deepest pools",
  deepestAndPrices: "Deepest pools, then Pyth prices",
  prices: "Pyth prices",
  matches: (n: number) => (n === 1 ? "1 token" : `${n} tokens`),
  openable: "Can be opened",
  tabsLabel: "Kinds of asset",
  pyth: "Pyth price",
  vol24: (usd: string) => `${usd} swapped in 24h`,
  opened: (age: string) => `Pool opened ${age}`,
  shallowHead: `Under the ${usdShort(FLOOR_USD)} liquidity floor`,
  shallowWhy: "Can't be opened",
  none: "No Raydium CPMM pool in SOL or in USDC matches.",
  noneOpenable: "No token that can be opened matches. These are under the floor:",
  noneAddress: "No Raydium CPMM pool in SOL or in USDC for this address.",
  sameTicker: (n: number, ticker: string) => `${n} tokens use $${ticker}`,
  liquidity: "liquidity",
  results: (n: number) => (n === 0 ? "No token found" : n === 1 ? "1 token found" : `${n} tokens found`),
};

/** The live list in the pool-average opening: tickers and addresses only (no names), activity from the records. */
export const LIVE = {
  label: "Find the token",
  placeholder: "Search a ticker, or paste a mint or pool address",
  help: "Anyone can copy a ticker and a logo. Pick by the mint address, the token's only identity. Picking fills the pool below.",
  helpMint:
    "Anyone can copy a ticker and a logo. Pick by the mint address, the token's only identity. Picking fills the mint below, and the box checks that the program can read its supply.",
  loading: "Loading the tokens…",
  failed: "The token list could not be loaded. Paste the pool's address below.",
  failedMint: "The token list could not be loaded. Paste the mint's address below.",
  closed: "Pool-average campaigns are not open yet: the list shows what could be opened once they are.",
  swaps24: (n: number) => (n === 1 ? "1 swap recorded in 24h" : `${n} swaps recorded in 24h`),
  shallowHead: "Can't be opened yet",
  trending:
    "Tokens whose pool recorded a swap in the last 24 hours, most first. Read from the pools' own records; a token's creator can swap with their own wallets to climb this list.",
  built: (minutes: number) => (minutes < 1 ? "List updated just now." : `List updated ${minutes} min ago.`),
};

export const PICKED = {
  title: "The token",
  change: "Change",
  sameTicker: (others: number, ticker: string) =>
    `${others === 1 ? "Another token uses" : `${others} other tokens use`} $${ticker}. Check that this mint is the one you mean.`,
  poolsHead: "Its pool",
  poolsHint: "The campaign reads this pool's average price.",
  pool: (quote: string) => `${quote} pool`,
  belowFloor: `Under the ${usdShort(FLOOR_USD)} floor`,
};

export const PROTOTYPE = {
  title: "Token search · prototype",
  lede: "How the opening box will find what a campaign reads: a token's pool or a Pyth price. Pick a tab, type a ticker or a name, or paste an address.",
  feeds: (n: number) =>
    `Beside them, the ${n} Pyth prices on the program's mainnet list. The tabs' categories are examples; nothing on-chain says what a token is.`,
  sample: (captured: string, pools: number) =>
    `Sample, not live: ${pools.toLocaleString("en-US")} Raydium CPMM pools in SOL or USDC from Raydium's public pool list, captured ${captured}. Tickers and names come from that list here; the real search reads them from each token's metadata on-chain.`,
  mainnet:
    "These are mainnet tokens, and nothing is opened from this page: the explorer links point at the site's own cluster, and the icons appear only when the icon service reads mainnet.",
};

export const TABS: Record<TabId, { label: string; note: string }> = {
  all: { label: "All", note: "" },
  trending: {
    label: "Most active",
    note: `Pools that swapped at least ${usdShort(TRENDING_MIN_USD)} in the last 24 hours, most first. Read from the pools; a token's own creator can swap with their own wallets to climb this list.`,
  },
  new: { label: "New", note: `Pools opened in the last ${NEW_DAYS} days, newest first. Read from the pools.` },
  meme: {
    label: "Memes",
    note: 'Example tags: mints that end in "pump" or "bonk" (the launchpads\' mark), and five meme feeds of Pyth.',
  },
  bluechip: { label: "Blue chips", note: "Example tags: the largest assets, priced by Pyth, not by a pool." },
  rwa: { label: "RWA", note: "Example tags: the tokenized funds, the one stock and gold on the program's Pyth list." },
  perp: {
    label: "Perps",
    note: "A perpetual has no token of its own: a campaign on it reads the asset's price, here from Pyth. Facts of the perpetual itself (funding, open interest) would need a new reader. Example: the three largest assets.",
  },
};

export const FEED = {
  title: "The price",
  kind: "Price campaign, read from Pyth",
  id: "Feed",
  why: "The program reads this feed's sponsored account. Whether it is fresh enough to open is checked live in the real box.",
};
