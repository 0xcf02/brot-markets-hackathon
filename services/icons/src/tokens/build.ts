/**
 * Purpose: the token list itself (Sprint 43 §7.4), pure: from scan.ts's reads, each pool checked in the program's own
 *          order for the pool-average kind, as the opening box does (app/features/open-campaign/pool-check.ts): the
 *          kind's five parameters set, the pool trading, quoted in SOL or the config's USDC, its record readable, its
 *          token's mint allowed, its liquidity (twice the quote side, SOL at Pyth's price less its confidence) at the
 *          floor of slot 0, its age at slot 3. A pool that fails is kept with the error's name, shown apart and never
 *          pickable. Pools grouped by token, deepest first; a token's ticker only as `tickerOf` lets a screen print it.
 *          The activity is read from the pool's own record: its last entry and how many entries the last day holds
 *          (one at most every 15 s, at most 100). The list never holds a name or any other free text of the creator.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
import {
  chargedPrice,
  checkPoolMint,
  isRefusal,
  netOf,
  poolLiquidityMicroUsd,
  poolQuoteSide,
  readCpmmPool,
  readPoolRecord,
  readPriceUpdate,
  refuse,
  SOL_USD_FEED_HEX,
  SYSTEM_PROGRAM_ID,
  swapsEnabled,
  tickerOf,
  tokenSymbolOf,
  type BrotErrorName,
  type FetchedAccount,
} from "@brot/sdk/read";

import type { Context, Found, Read } from "./scan";

/** Pools under the floor that are still listed, apart, deepest first. */
export const MAX_SHALLOW = 300;
/** The floor shown while slot 0 is unset (answer 4's US$50,000). */
export const DEFAULT_FLOOR_USD = 50_000;
const DAY = 86_400n;

export type ListPool = {
  address: string;
  quote: "SOL" | "USDC";
  /** Twice the quote side, whole US$. */
  usd: number;
  /** Unix seconds. */
  opened: number;
  lastSwap: number | null;
  swaps24: number;
  /** The program's error a pool-average opening on it would meet first; null when it would open. */
  refusal: BrotErrorName | null;
};
export type ListToken = { mint: string; ticker: string | null; usd: number; openable: boolean; pools: ListPool[] };
export type TokenList = {
  builtAt: number;
  floorUsd: number;
  kindOpen: boolean;
  solUsd: number | null;
  tokens: ListToken[];
};

export type SolPrice = { price: bigint; exponent: number } | null;

/** SOL/USD at the program's charged price (price less confidence), freshness not judged: a list, not an opening. */
export function solPriceOf(account: FetchedAccount | null): SolPrice {
  if (!account) return null;
  try {
    const reading = readPriceUpdate(account.owner, account.data, SOL_USD_FEED_HEX);
    return { price: chargedPrice(reading), exponent: reading.exponent };
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** A quote amount in whole US$ (twice the side, as the program values a pool); 0 without a SOL price. */
export function usdOf(quote: bigint, sol: boolean, price: SolPrice): number {
  if (sol && !price) return 0;
  const micro = poolLiquidityMicroUsd(quote, sol, () => ({ ...price!, publishTime: 0n }));
  return Number(micro / 1_000_000n);
}

/** The config's USDC mint, or null while it is unset (the System Program's address). */
export const usdcOf = (ctx: Context): string | null =>
  ctx.config.usdcMint === SYSTEM_PROGRAM_ID ? null : (ctx.config.usdcMint as string);

/** The floor from slot 0, and whether all five of the kind's slots are set. */
export function floorOf(ctx: Context): { floorUsd: number; kindOpen: boolean } {
  const slots = ctx.config.kindParams.slots.map((v) => BigInt(v));
  const kindOpen = [0, 1, 2, 3, 4].every((i) => (slots[i] ?? 0n) !== 0n);
  return { floorUsd: slots[0] ? Number(slots[0]) : DEFAULT_FLOOR_USD, kindOpen };
}

/** The pools worth reading whole: quote side (before fees) at least `minUsd`. */
export function worthReading(found: readonly Found[], price: SolPrice, minUsd: number): Found[] {
  return found.filter((f) => usdOf(f.quoteGross, f.sol, price) >= minUsd);
}

function poolOf(r: Read, ctx: Context, price: SolPrice, mainnet: boolean): ListPool | null {
  if (!r.account) return null;
  let pool;
  try {
    pool = readCpmmPool(r.account.owner, r.account.data, mainnet);
  } catch {
    return null;
  }
  const now = ctx.clock.unixTimestamp;
  const slots = ctx.config.kindParams.slots.map((v) => BigInt(v));
  const usdc = usdcOf(ctx);
  const out: ListPool = {
    address: r.pool,
    quote: r.sol ? "SOL" : "USDC",
    usd: 0,
    opened: Number(pool.openTime),
    lastSwap: null,
    swaps24: 0,
    refusal: null,
  };
  try {
    const { quote } = poolQuoteSide(pool, usdc);
    const base = quote === 0 ? 1 : 0;
    out.usd = usdOf(netOf(pool, quote, r.quoteGross), r.sol, price);
    if (r.record) {
      const ring = readPoolRecord(r.record.owner, r.record.data, r.pool, base === 0, mainnet);
      out.lastSwap = Number(ring.lastUpdate);
      out.swaps24 = ring.entries.filter((e) => e.stamp >= now - DAY).length;
    }
    if (![0, 1, 2, 3, 4].every((i) => (slots[i] ?? 0n) !== 0n)) refuse("ReaderKindNotOpen");
    if (!swapsEnabled(pool) || pool.openTime > now) refuse("PoolNotTrading");
    if (!r.record) refuse("PoolRecordMismatch");
    if (!r.mint) refuse("PoolRecordMismatch");
    checkPoolMint(r.mint.owner, r.mint.data);
    if (r.sol && !price) refuse("SolUsdStale");
    if (BigInt(out.usd) < slots[0]!) refuse("PoolTooShallow");
    if (now - pool.openTime < slots[3]!) refuse("PoolTooYoung");
  } catch (error) {
    if (!isRefusal(error)) throw error;
    out.refusal = error.errorName;
  }
  return out;
}

/** The list: tokens with an openable pool first, deepest first; then at most `MAX_SHALLOW` others. */
export function buildList(reads: readonly Read[], ctx: Context, mainnet: boolean, builtAt: number): TokenList {
  const price = solPriceOf(ctx.solUsd);
  const byMint = new Map<string, ListToken>();
  for (const r of reads) {
    const pool = poolOf(r, ctx, price, mainnet);
    if (!pool) continue;
    const token = byMint.get(r.base) ?? {
      mint: r.base,
      ticker: tickerOf(tokenSymbolOf(r.base, { mint: r.mint, metadata: r.metadata })),
      usd: 0,
      openable: false,
      pools: [],
    };
    token.pools.push(pool);
    byMint.set(r.base, token);
  }
  const tokens = [...byMint.values()];
  for (const t of tokens) {
    t.pools.sort((a, b) => Number(a.refusal !== null) - Number(b.refusal !== null) || b.usd - a.usd);
    t.openable = t.pools[0]!.refusal === null;
    t.usd = t.pools[0]!.usd;
  }
  const deepest = (a: ListToken, b: ListToken) => b.usd - a.usd;
  const open = tokens.filter((t) => t.openable).sort(deepest);
  const shallow = tokens
    .filter((t) => !t.openable)
    .sort(deepest)
    .slice(0, MAX_SHALLOW);
  const { floorUsd, kindOpen } = floorOf(ctx);
  const solUsd = price ? Number(price.price) * 10 ** price.exponent : null;
  return { builtAt, floorUsd, kindOpen, solUsd, tokens: [...open, ...shallow] };
}
