/**
 * Purpose: the search behind "What should the chain answer?" (spec 3.12; TP §3.6, the creation box), which completes
 *          what a person types into campaigns the chain can check, like a search bar's suggestions: the pinned Pyth
 *          feeds and content/account-names.json, then the templates whose words match, grouped by kind. It reads a
 *          number as the target ("120000", "120,000", "120k"), or a move in percent from the live price ("falls 5%",
 *          "+10%"; both ways when no direction is said), a direction ("reach", "touch", "fall", "drop"…) and a duration
 *          ("30 days", "2 weeks", "15 min", "1h"; query-parts.ts). With the live price of a feed it never offers a
 *          target already met (the program refuses one): a target below the price reads "falls to". An empty box starts
 *          with examples a fair way off the price. Outside the grammar, "we can't check this on-chain" and the three
 *          nearest templates. Pure and local: the query is never sent or stored (D-j); a pick fills only these fields,
 *          which the box then checks like typed ones. A graduation campaign is offered no target: its curve's threshold
 *          is its target. A reviewed curve is found by its ticker with or without its "$" ("brot" finds "$BROT").
 * Version: 0.4.0 (the question catalogue: a percent, minutes and hours; 0.3.2, Sprint 34's review: v5's durations,
 *          no 3-to-90-day bounds; 0.3.1, reviewed curves; 0.3.0, the sixth kind; 0.2.0, the UI overhaul: direction,
 *          duration, "k", prices)
 * Sprint:  19 (site: open a campaign), in the UI overhaul; the sixth kind's site; 34; the question catalogue
 */
import type { OpenKindName } from "./kind-name";
import { TEMPLATES } from "./kinds";
import type { KnownName } from "./names";
import { durationIn, numberIn, percentIn, plainPrice } from "./query-parts";

export type Suggestion = {
  kind: OpenKindName;
  feedHex?: string;
  feedSymbol?: string;
  account?: string;
  name?: string;
  /** In the kind's unit, as the target field takes it. */
  target?: string;
  direction?: "above" | "below";
  /** A deadline this many days from now, when the query says one (from 1, prefill.ts's LINK_DAYS). */
  days?: number;
  /** A deadline this many seconds from now, when the query says minutes or hours (from 900, v5's floor). */
  secs?: number;
  /** The target was read as a move of this many percent from the live price ("falls 5%"). */
  percent?: number;
  /** The target is a suggestion of ours, not a number the person typed. */
  example?: boolean;
  /** The feed has no fresh, verified price right now: the box will say so. */
  stale?: boolean;
};
export type SearchResult = { outside: boolean; items: Suggestion[] };
type Direction = "above" | "below";

/** A pinned feed; `usable` and `price` (US$) when the box has read it. */
export type FeedSource = { hex: string; symbol: string; usable?: boolean; price?: number | null };
export type SearchSources = { feeds: readonly FeedSource[]; names: readonly KnownName[] };

const ALIASES: Record<string, string[]> = {
  BTC: ["bitcoin"],
  SOL: ["solana"],
  ETH: ["ether", "ethereum"],
  XAU: ["gold"],
};
const BELOW = ["fall", "falls", "drop", "drops", "dip", "dips", "below", "under", "down", "sink", "sinks", "crash"];
const ABOVE = ["reach", "reaches", "touch", "touches", "hit", "hits", "above", "over", "up", "rise", "rises"];
// Words that join a sentence and name nothing: "in" would find INF/USD and "to" the burn kind's "token".
const STOP = ["in", "to", "at", "by", "on", "of", "the", "for", "and", "or", "is", "it", "be", "will", "than", "from"];

// The examples an empty box starts with come from the best-known assets first, then in the list's order.
const FAMOUS = ["BTC", "SOL", "ETH"];
const fame = (f: FeedSource) => {
  const i = FAMOUS.indexOf(f.symbol.split("/")[0]);
  return i < 0 ? FAMOUS.length : i;
};

const allKinds = (): Suggestion[] => TEMPLATES.map((t) => ({ kind: t.kind }));

/** Grouped by kind, the groups in the order of their best suggestion: the order the list shows and the arrows walk. */
const grouped = (items: Suggestion[]) =>
  [...new Set(items.map((s) => s.kind))].flatMap((kind) => items.filter((s) => s.kind === kind));

function trigrams(text: string): Set<string> {
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= text.length; i++) grams.add(text.slice(i, i + 3));
  return grams;
}

/** A round example target a fair way off the price, so a fresh draft is never decided at birth (the prototype's). */
const exampleTarget = (price: number, direction: Direction) =>
  plainPrice(price * (direction === "below" ? 0.85 : 1.25), 2);

/**
 * A move in percent from the live price ("SOL falls 5%"): the target the price would touch, to five significant digits
 * rounded away from the price, both ways unless a direction or a sign was typed. Without a price read, the direction
 * only; a fall of 100% or more names no price at all. The program still checks its 1% minimum distance
 * (`MIN_DISTANCE_BPS_PRICE`).
 */
function movedBy(f: FeedSource, pct: number, said: Direction | undefined): Suggestion[] {
  const base: Suggestion = { kind: "price", feedHex: f.hex, feedSymbol: f.symbol, percent: pct };
  const ways: Direction[] = said ? [said] : ["above", "below"];
  const price = f.usable !== false && f.price != null && f.price > 0 ? f.price : null;
  return ways.map((direction) => {
    if (f.usable === false) return { ...base, direction, stale: true };
    const factor = direction === "below" ? 1 - pct / 100 : 1 + pct / 100;
    if (price === null || factor <= 0) return { ...base, direction };
    return { ...base, direction, target: plainPrice(price * factor, 5, direction === "below" ? "down" : "up") };
  });
}

/** One feed's suggestion: the person's number and direction, or our example; never a target already met. */
function feedSuggestion(f: FeedSource, target: string | undefined, said: Direction | undefined): Suggestion {
  const base: Suggestion = { kind: "price", feedHex: f.hex, feedSymbol: f.symbol };
  if (f.usable === false) return { ...base, target, direction: said, stale: true };
  const price = f.price != null && f.price > 0 ? f.price : null;
  if (target === undefined) {
    if (price === null) return { ...base, direction: said };
    const direction = said ?? "above";
    return { ...base, direction, target: exampleTarget(price, direction), example: true };
  }
  if (price === null) return said ? { ...base, target, direction: said } : { ...base, target };
  // A target on the far side of the price only reads one way: reaching it from below, or falling to it from above.
  const direction = Number(target) > price ? "above" : "below";
  return { ...base, target, direction };
}

export function search(query: string, sources: SearchSources, limit = 12): SearchResult {
  const q = query.trim().toLowerCase();
  const fresh = sources.feeds
    .filter((f) => f.usable && f.price != null && f.price > 0)
    .sort((a, b) => fame(a) - fame(b));
  if (!q)
    return {
      outside: false,
      items: [...fresh.slice(0, 3).map((f) => feedSuggestion(f, undefined, undefined)), ...allKinds()],
    };
  const { days, secs, rest: undated } = durationIn(q);
  const { pct, sign, rest } = percentIn(undated);
  // A percent names the target from the price: no other number in the query is one.
  const target = pct === undefined ? numberIn(rest) : undefined;
  /** The query's number as a kind's target: a curve's is its threshold, never typed. */
  const kindTarget = (kind: OpenKindName) => (kind === "curve" ? undefined : target);
  const words = rest.split(/[^a-z0-9$]+/).filter((w) => w.length > 1 && !/^\d/.test(w) && !STOP.includes(w));
  const said: Direction | undefined =
    sign === "-" || words.some((w) => BELOW.includes(w))
      ? "below"
      : sign === "+" || words.some((w) => ABOVE.includes(w))
        ? "above"
        : undefined;
  const hit = (keys: string[]) =>
    words.some((w) => keys.some((k) => k.startsWith(w) || (w.length > 3 && w.startsWith(k))));
  const items: Suggestion[] = [];
  for (const feed of sources.feeds) {
    const asset = feed.symbol.split("/")[0];
    const keys = [asset.toLowerCase(), feed.symbol.toLowerCase(), ...(ALIASES[asset] ?? [])];
    if (hit(keys)) items.push(...(pct === undefined ? [feedSuggestion(feed, target, said)] : movedBy(feed, pct, said)));
  }
  // A price word or a bare number, and no asset: the fresh feeds whose price is near the number, closest first.
  const priceWords = hit([...(TEMPLATES.find((t) => t.kind === "price")?.words ?? [])]) || said !== undefined;
  const bare = words.length === 0 && (target !== undefined || pct !== undefined);
  if (!items.some((it) => it.kind === "price") && pct !== undefined && (priceWords || bare)) {
    for (const f of fresh.slice(0, 3)) items.push(...movedBy(f, pct, said));
  } else if (!items.some((it) => it.kind === "price") && (priceWords || bare)) {
    const near = fresh
      .filter((f) => !target || (Number(target) > f.price! / 3 && Number(target) < f.price! * 3))
      .sort((a, b) =>
        target ? Math.abs(Math.log(Number(target) / a.price!)) - Math.abs(Math.log(Number(target) / b.price!)) : 0,
      );
    for (const f of near.slice(0, 3)) items.push(feedSuggestion(f, target, said));
  }
  for (const known of sources.names) {
    const keys = known.name
      .toLowerCase()
      .split(/[^a-z0-9$]+/)
      .filter(Boolean)
      .flatMap((key) => (key.startsWith("$") && key.length > 1 ? [key, key.slice(1)] : [key]));
    if (hit(keys) || known.address === query.trim())
      items.push({ kind: known.kind, account: known.address, name: known.name, target: kindTarget(known.kind) });
  }
  for (const t of TEMPLATES) {
    const named = items.some((it) => it.kind === t.kind);
    const typed = t.kind === "price" ? undefined : kindTarget(t.kind);
    if (!named && hit([...t.words])) items.push({ kind: t.kind, target: typed });
  }
  const withDays = (list: Suggestion[]) =>
    days ? list.map((it) => ({ ...it, days })) : secs ? list.map((it) => ({ ...it, secs })) : list;
  if (items.length > 0) return { outside: false, items: withDays(grouped(items.slice(0, limit))) };
  if (q.length < 3) return { outside: false, items: allKinds() };
  const grams = trigrams(q);
  const score = (list: readonly string[]) => [...trigrams(list.join(" "))].filter((g) => grams.has(g)).length;
  const nearest = [...TEMPLATES].sort((a, b) => score(b.words) - score(a.words)).slice(0, 3);
  return { outside: true, items: nearest.map((t) => ({ kind: t.kind })) };
}
