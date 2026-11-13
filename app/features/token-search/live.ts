/**
 * Purpose: the live token list (Sprint 43 §7.4) as the search shows it, pure: the read API's `GET /api/v1/tokens`
 *          (built from the chain by services/icons, src/tokens/build.ts) checked for its shape, then turned into the
 *          search's tokens: one per mint, its pools as listed (openable first, deepest first), its activity from its
 *          pools' own records, and, for a token that cannot be opened, why in a few words from the program's error.
 *          The list carries no name, only a ticker as `tickerOf` lets a screen print it. Fetched once per page, whole:
 *          the browser filters it, so what a creator types is never sent.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
import { API_BASE } from "@/lib/api-client";
import { launchpadMint, usdShort, type Token } from "./model";

export type LivePool = {
  address: string;
  quote: "SOL" | "USDC";
  usd: number;
  opened: number;
  lastSwap: number | null;
  swaps24: number;
  refusal: string | null;
};
export type LiveToken = { mint: string; ticker: string | null; usd: number; openable: boolean; pools: LivePool[] };
export type LiveList = {
  builtAt: number;
  floorUsd: number;
  kindOpen: boolean;
  solUsd: number | null;
  tokens: LiveToken[];
};

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPool = (p: unknown): p is LivePool => {
  const x = p as LivePool;
  return (
    typeof x?.address === "string" &&
    (x.quote === "SOL" || x.quote === "USDC") &&
    isNum(x.usd) &&
    isNum(x.opened) &&
    isNum(x.swaps24) &&
    (x.refusal === null || typeof x.refusal === "string")
  );
};

/** The answer's shape, or null: a token with no pool, or a field of the wrong type, refuses the whole list. */
export function parseLiveList(body: unknown): LiveList | null {
  const l = body as LiveList;
  if (!l || !isNum(l.builtAt) || !isNum(l.floorUsd) || typeof l.kindOpen !== "boolean" || !Array.isArray(l.tokens))
    return null;
  const ok = l.tokens.every(
    (t) =>
      typeof t?.mint === "string" &&
      (t.ticker === null || typeof t.ticker === "string") &&
      typeof t.openable === "boolean" &&
      Array.isArray(t.pools) &&
      t.pools.length > 0 &&
      t.pools.every(isPool),
  );
  return ok ? l : null;
}

/** Why a token cannot be opened, in a few words, from the error its deepest pool meets first. */
export function whyNot(refusal: string | null, floorUsd: number): string | null {
  if (refusal === null) return null;
  const words: Record<string, string> = {
    PoolTooShallow: `Under the ${usdShort(floorUsd)} liquidity floor`,
    PoolTooYoung: "Pool younger than the minimum age",
    PoolMintAuthorityLive: "Its mint can still print or freeze the token",
    PoolMintNotAllowed: "Its mint carries an extension campaigns refuse",
    PoolNotTrading: "The pool is not trading",
    PoolRecordMismatch: "The pool has no price record yet",
    ReaderBadLayout: "No swap in the pool's current price record",
    ReaderKindNotOpen: "Pool-average campaigns are not open yet",
    SolUsdStale: "The SOL price could not be read",
  };
  return words[refusal] ?? "Can't be opened";
}

/** The search's tokens, each with its activity and, when it cannot be opened, why. */
export function liveTokens(list: LiveList): Token[] {
  const tickers = new Map<string, number>();
  for (const t of list.tokens)
    if (t.ticker) tickers.set(t.ticker.toUpperCase(), (tickers.get(t.ticker.toUpperCase()) ?? 0) + 1);
  return list.tokens.map((t) => ({
    type: "pool",
    mint: t.mint,
    ticker: t.ticker,
    name: null,
    pools: t.pools.map((p) => ({ address: p.address, quote: p.quote, usd: p.usd })),
    usd: t.usd,
    vol24: 0,
    swaps24: t.pools.reduce((n, p) => n + p.swaps24, 0),
    opened: Math.min(...t.pools.map((p) => p.opened)),
    openable: t.openable,
    why: t.openable ? null : whyNot(t.pools[0]!.refusal, list.floorUsd),
    sameTicker: t.ticker ? (tickers.get(t.ticker.toUpperCase()) ?? 1) : 1,
    tags: launchpadMint(t.mint) ? ["meme"] : [],
  }));
}

/** The list from the read API, or null when it cannot be had or read (the box then keeps the paste alone). */
export async function fetchLiveList(base: string = API_BASE, get: typeof fetch = fetch): Promise<LiveList | null> {
  try {
    const answer = await get(`${base.replace(/\/+$/, "")}/api/v1/tokens`, { signal: AbortSignal.timeout(15_000) });
    return answer.ok ? parseLiveList(await answer.json()) : null;
  } catch {
    return null;
  }
}
