/**
 * Purpose: what the site reads to name a graduation campaign's curve (curve-name.ts), without React: each pool, for its
 *          base mint (since Sprint 43 a pool-average campaign's Raydium CPMM pool too, for its token and the unit its
 *          prices are written in); then each mint with its Metaplex metadata account, for the symbol. Two getMultipleAccounts per
 *          batch of pools, in batches of 100 accounts, through the site's RPC, decoded by the SDK's readers (owner
 *          first). A pool's answer is kept for the page's life, as a promise, so the list, a card, the campaign page and
 *          the creation box share one read; a read that fails is forgotten, and the next asks again.
 * Version: 0.2.0 (Sprint 43: a Raydium CPMM pool's token and unit, for a pool-average campaign)
 * Sprint:  the sixth kind's site, after 05; 43
 */
import {
  configAddress,
  cpmmOwner,
  decodeGlobalConfig,
  fetchRaw,
  fetchRawMany,
  isRefusal,
  poolQuoteSide,
  readCpmmPool,
  readCurveBaseMint,
  SYSTEM_PROGRAM_ID,
  WSOL_MINT,
  tokenMetadataAddress,
  tokenSymbolOf,
  type FetchedAccount,
  type SolanaRpc,
} from "@brot/sdk/read";

import type { PoolUnit } from "./pool-unit";

/**
 * A curve's token: its base mint and the symbol its metadata stores (raw bytes; `null` when it stores none). Since
 * Sprint 43 also a Raydium CPMM pool's (a pool-average campaign's), with the unit its prices are written in.
 */
export type CurveToken = { mint: string; symbol: Uint8Array | null; unit?: PoolUnit };
/** Pool → its token, or `null` for a pool the reader refuses or that does not exist. */
export type CurveTokens = ReadonlyMap<string, CurveToken | null>;
export type CurveCache = { pending: Map<string, Promise<CurveToken | null>>; settled: Map<string, CurveToken | null> };

const BATCH = 100;
/** The page's one cache: what the list read, the campaign page finds. */
export const pageCache: CurveCache = { pending: new Map(), settled: new Map() };

async function fetchAll(rpc: SolanaRpc, addresses: readonly string[]): Promise<(FetchedAccount | null)[]> {
  const out: (FetchedAccount | null)[] = [];
  for (let i = 0; i < addresses.length; i += BATCH) {
    out.push(...(await fetchRawMany(rpc, addresses.slice(i, i + BATCH))));
  }
  return out;
}

type Base = { mint: string; unit?: PoolUnit } | null;

/**
 * The pool's token: a DBC curve's base mint, or a CPMM pool's side that is not its quote (wSOL, or the config's USDC,
 * read once when a pool has no wSOL side), with its unit; `null` when the bytes are neither.
 */
async function baseOf(pool: FetchedAccount | null, usdc: () => Promise<string | null>): Promise<Base> {
  if (!pool) return null;
  try {
    if (!cpmmOwner(pool.owner, false)) return { mint: readCurveBaseMint(pool.owner, pool.data) };
    const parsed = readCpmmPool(pool.owner, pool.data);
    const { quote, sol } = poolQuoteSide(parsed, parsed.mints.includes(WSOL_MINT) ? null : await usdc());
    const base = quote === 0 ? 1 : 0;
    const unit: PoolUnit = {
      quote: sol ? "SOL" : "USDC",
      quoteDecimals: parsed.decimals[quote],
      baseDecimals: parsed.decimals[base],
    };
    return { mint: parsed.mints[base], unit };
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** The config's USDC mint, read once per batch and only if asked. */
function usdcOnce(rpc: SolanaRpc): () => Promise<string | null> {
  let read: Promise<string | null> | null = null;
  return () =>
    (read ??= configAddress()
      .then((at) => fetchRaw(rpc, at))
      .then((raw) => {
        const mint = raw ? decodeGlobalConfig(raw).usdcMint : SYSTEM_PROGRAM_ID;
        return mint === SYSTEM_PROGRAM_ID ? null : mint;
      }));
}

async function readBatch(rpc: SolanaRpc, pools: readonly string[]): Promise<Map<string, CurveToken | null>> {
  const usdc = usdcOnce(rpc);
  const bases = await Promise.all((await fetchAll(rpc, pools)).map((pool) => baseOf(pool, usdc)));
  const mints = bases.map((b) => b?.mint ?? null);
  const named = [...new Set(mints.filter((m): m is string => m !== null))];
  const metadata = await Promise.all(named.map((mint) => tokenMetadataAddress(mint)));
  const accounts = await fetchAll(rpc, [...named, ...metadata]);
  const symbols = new Map(
    named.map((mint, i) => [mint, tokenSymbolOf(mint, { mint: accounts[i], metadata: accounts[named.length + i] })]),
  );
  return new Map(
    pools.map((pool, i) => {
      const base = bases[i];
      if (base === null) return [pool, null];
      const token: CurveToken = { mint: base.mint, symbol: symbols.get(base.mint) ?? null };
      return [pool, base.unit ? { ...token, unit: base.unit } : token];
    }),
  );
}

/** Each pool's token, from the cache or read once; throws when a read it waits on failed. */
export async function readCurveTokens(
  rpc: SolanaRpc,
  pools: readonly string[],
  cache: CurveCache = pageCache,
): Promise<CurveTokens> {
  const fresh = [...new Set(pools)].filter((pool) => !cache.settled.has(pool) && !cache.pending.has(pool));
  if (fresh.length > 0) {
    const batch = readBatch(rpc, fresh);
    for (const pool of fresh) {
      const one = batch.then((read) => read.get(pool) ?? null);
      cache.pending.set(pool, one);
      one.then(
        (token) => cache.settled.set(pool, token),
        () => undefined,
      );
      one.finally(() => cache.pending.delete(pool)).catch(() => undefined);
    }
  }
  // Every answer is taken now, before any wait, so a read that settles meanwhile cannot slip between the two maps.
  const waits = pools.map((pool) =>
    cache.settled.has(pool)
      ? Promise.resolve(cache.settled.get(pool) ?? null)
      : (cache.pending.get(pool) ?? Promise.resolve(null)),
  );
  const tokens = await Promise.all(waits);
  return new Map(pools.map((pool, i) => [pool, tokens[i]]));
}
