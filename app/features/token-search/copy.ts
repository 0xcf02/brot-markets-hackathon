/**
 * Purpose: the words of the token search (Sprint 43 §7.4), in one place: the label, the help, the groups, the
 *          warning when several tokens print one ticker, the picked token's pools, and the prototype's own banner.
 *          Since 0.3.0, the live list's own words (LIVE): the search inside the pool-average opening. Since 0.4.0, the
 *          opening box's first search (ASSET) and the questions a picked asset can be asked (QUESTION).
 * Version: 0.4.0 (the box's first search; 0.3.0, the live list; 0.2.0, the tabs and the Pyth feeds)
 * Sprint:  43 (finding a token by its ticker), prototype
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
  loading: "Loading the tokens…",
  failed: "The token list could not be loaded. Paste the pool's address below.",
  closed: "Pool-average campaigns are not open yet: the list shows what could be opened once they are.",
  swaps24: (n: number) => (n === 1 ? "1 swap recorded in 24h" : `${n} swaps recorded in 24h`),
  shallowHead: "Can't be opened yet",
  trending:
    "Tokens whose pool recorded a swap in the last 24 hours, most first. Read from the pools' own records; a token's creator can swap with their own wallets to climb this list.",
  built: (minutes: number) => (minutes < 1 ? "List updated just now." : `List updated ${minutes} min ago.`),
};

/** The opening box's first search: the Pyth prices and the live list together, before any kind is picked. */
export const ASSET = {
  label: "Find the token or the price",
  placeholder: "Search a ticker, or paste a mint or pool address",
  help: "The Pyth prices the program reads, and the tokens with a Raydium pool it can read. Anyone can copy a ticker and a logo: pick a token by its mint address, its only identity.",
  loading: "Loading the tokens… The Pyth prices are already listed.",
  failed:
    "The token list could not be loaded. The Pyth prices are listed, and a pool's address can still be pasted under Pool average.",
  ask: (name: string) => `Ask about ${name}`,
  change: "Change",
  pyth: "Pyth price",
};

/** What can be asked of a picked asset: the kinds that read it, as one line each. */
export const QUESTION = {
  price: { title: "Its price touches a target", sub: "At any moment before the deadline, read from Pyth." },
  close: { title: "Its price at the deadline", sub: "Above or below a target when the campaign ends, read from Pyth." },
  average: {
    title: "Its price",
    sub: "Its average price in its own Raydium pool over the campaign's window (Pool average).",
  },
  burn: {
    title: "Its supply falls",
    sub: "Burned down to a target (Burn). Only a classic SPL token: the box checks it.",
  },
} as const;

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
