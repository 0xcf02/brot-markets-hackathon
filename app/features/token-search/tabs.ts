/**
 * Purpose: the token search's tabs and what each lists (prototype), pure: All; Most active in 24 hours and New, both
 *          read from the pools themselves (volume at least US$10,000; opened in the last 30 days); and Memes, Blue
 *          chips, RWA and Perps, from example tags. A token may sit in several tabs. All opens on the deepest pools, then the Pyth prices. A query narrows the tab: exact
 *          ticker, then a prefix, then a name, a Pyth feed before a pool at the same rank (the safer kind), then the
 *          tab's own order; the tokens under the floor apart. A pasted address ignores the tab and finds its mint or
 *          pool exactly. The query is never sent or kept (§7.4).
 * Version: 0.3.0 (All opens on the deepest pools and then the prices; 0.2.0, Most active by its swaps in 24 hours)
 * Sprint:  43 (finding a token by its ticker), prototype
 */
import { FIRST_LOOK, MAX_HITS, rank, type Asset, type Feed, type Tag, type Token } from "./model";

export type TabId = "all" | "trending" | "new" | Tag;
export const TRENDING_MIN_USD = 10_000;
export const NEW_DAYS = 30;

export const TAB_IDS: readonly TabId[] = ["all", "trending", "new", "meme", "bluechip", "rwa", "perp"];

export type Found = {
  mode: "first" | "address" | "text";
  hits: Asset[];
  /** Matching pool tokens with no pool at the floor: shown apart, never pickable. */
  shallow: Token[];
  /** The pool a pasted address named, when it was a pool and not a mint. */
  pool: string | null;
};

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function inTab(a: Asset, tab: TabId, now: number): boolean {
  if (tab === "all") return true;
  if (tab === "trending")
    return a.type === "pool" && (a.swaps24 !== undefined ? a.swaps24 > 0 : a.vol24 >= TRENDING_MIN_USD);
  if (tab === "new") return a.type === "pool" && now - a.opened <= NEW_DAYS * 86_400;
  return a.tags.includes(tab);
}

/** The tab's own order: volume, newest, or a feed first and then the deepest pool. */
function order(tab: TabId) {
  return (a: Asset, b: Asset): number => {
    if (tab === "trending" && a.type === "pool" && b.type === "pool")
      return (b.swaps24 ?? b.vol24) - (a.swaps24 ?? a.vol24);
    if (tab === "new" && a.type === "pool" && b.type === "pool") return b.opened - a.opened;
    if (a.type !== b.type) return a.type === "feed" ? -1 : 1;
    return a.type === "pool" && b.type === "pool" ? b.usd - a.usd : 0;
  };
}

const openable = (a: Asset) => a.type === "feed" || a.openable;

/** What can be picked in each tab, for its label. */
export function tabCount(assets: readonly Asset[], tab: TabId, now: number): number {
  return assets.filter((a) => openable(a) && inTab(a, tab, now)).length;
}

export function findAssets(tokens: readonly Token[], feeds: readonly Feed[], tab: TabId, query: string, now: number) {
  const q = query.trim().replace(/^\$/, "");
  if (ADDRESS.test(q)) {
    const byMint = tokens.find((t) => t.mint === q);
    const byPool = byMint ? undefined : tokens.find((t) => t.pools.some((p) => p.address === q));
    const t = byMint ?? byPool;
    const split = !t ? { hits: [], shallow: [] } : t.openable ? { hits: [t], shallow: [] } : { hits: [], shallow: [t] };
    return { mode: "address", ...split, pool: byPool ? q : null } satisfies Found;
  }
  const all: Asset[] = [...feeds, ...tokens].filter((a) => inTab(a, tab, now));
  if (!q) {
    const listed = all.filter(openable).sort(order(tab));
    // The first tab opens on the deepest pools and then the Pyth prices; the others on their whole list.
    const pools = listed.filter((a) => a.type === "pool").slice(0, FIRST_LOOK);
    const first = tab === "all" ? [...pools, ...listed.filter((a) => a.type === "feed")] : listed;
    return { mode: "first", hits: first.slice(0, MAX_HITS), shallow: [], pool: null } satisfies Found;
  }
  const needle = q.toLowerCase();
  const sort = order(tab);
  const ranked = all
    .map((a) => ({ a, r: rank(a, needle) }))
    .filter((x): x is { a: Asset; r: number } => x.r !== null)
    .sort((x, y) => x.r - y.r || sort(x.a, y.a))
    .map((x) => x.a);
  return {
    mode: "text",
    hits: ranked.filter(openable).slice(0, MAX_HITS),
    shallow: ranked.filter((a): a is Token => !openable(a)).slice(0, MAX_HITS),
    pool: null,
  } satisfies Found;
}
