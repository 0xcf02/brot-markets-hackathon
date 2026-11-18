/**
 * Purpose: the account slot of a pool-average campaign (Sprint 43 section 6): the Raydium CPMM pool and the four
 *          accounts it names, checked live in `validatePoolOpening`'s order up to the target (the kind's parameters
 *          set, the pool trading, quoted in SOL or the config's USDC, its own record, mint and vaults, its liquidity in
 *          US$ at the opening's SOL/USD price, its age, a record reaching back ten minutes); then what the box shows
 *          beside the target: the price now, the recent average, the liquidity, the unit and the token. The target and
 *          the window are checked by the whole opening check (validateOpenCampaign). Pure: the box passes what it read.
 * Version: 0.1.1 (Sprint 44's fix round: the mainnet build opens the kind since T-3b; the owner gate stays)
 * Sprint:  43 (the pool-price kind's site); 44
 */
import type { Address } from "@solana/kit";
import {
  checkPoolMint,
  isRefusal,
  netOf,
  poolLiquidityMicroUsd,
  poolQuoteSide,
  poolRecentAverage,
  poolSpot,
  poolVaultAmount,
  readCpmmPool,
  readPoolRecord,
  readSolUsdPrice,
  refuse,
  swapsEnabled,
  tickerOf,
  tokenSymbolOf,
  type BrotErrorName,
  type ChainTime,
  type FetchedAccount,
  type GlobalConfig,
} from "@brot/sdk/read";

import type { PoolUnit } from "./pool-target";

/** The pool's four accounts as read (the record, the token's mint, vault 0, vault 1), and the mint's metadata. */
export type PoolAccountsRead = {
  accounts: readonly FetchedAccount[];
  metadata: FetchedAccount | null;
  usdcMint: string | null;
};

/** What the box shows of an accepted pool. */
export type PoolRead = {
  unit: PoolUnit;
  /** Q32.32 quote atoms per token atom, as the record keeps the price. */
  spot: bigint;
  recent: bigint;
  liquidityMicroUsd: bigint;
  mint: string;
  ticker: string | null;
};

export type PoolState = { ok: true; pool: PoolRead } | { ok: false; refusal: BrotErrorName | "missing" };

type Ctx = { config: GlobalConfig; clock: ChainTime; solUsd: FetchedAccount | null; mainnetBuild: boolean };

const RECENT_SPAN = 600n;

function check(pool: FetchedAccount, read: PoolAccountsRead, ctx: Ctx): PoolRead {
  const slots = ctx.config.kindParams.slots;
  // Sprint 44: no build refusal on mainnet since T-3b (the switch decides); the pool's owner is still gated by build.
  if ([0, 1, 2, 3, 4].some((i) => (slots[i] ?? 0n) === 0n)) refuse("ReaderKindNotOpen");
  const parsed = readCpmmPool(pool.owner, pool.data, ctx.mainnetBuild);
  const now = ctx.clock.unixTimestamp;
  if (!swapsEnabled(parsed) || parsed.openTime > now) refuse("PoolNotTrading");
  const { quote, sol } = poolQuoteSide(parsed, read.usdcMint);
  const base = quote === 0 ? 1 : 0;
  const [record, mint, vault0, vault1] = read.accounts;
  if (!record || record.address !== parsed.record) refuse("PoolRecordMismatch");
  const ring = readPoolRecord(record.owner, record.data, pool.address, base === 0, ctx.mainnetBuild);
  if (!mint || mint.address !== parsed.mints[base]) refuse("PoolRecordMismatch");
  checkPoolMint(mint.owner, mint.data);
  const net = (side: 0 | 1, vault: FetchedAccount | undefined) => {
    if (!vault || vault.address !== parsed.vaults[side]) refuse("PoolRecordMismatch");
    return netOf(parsed, side, poolVaultAmount(vault.owner, vault.data));
  };
  const nets = [net(0, vault0), net(1, vault1)];
  const solUsd = () => readSolUsdPrice(ctx.solUsd ?? refuse("SolUsdStale"), ctx.clock, ctx.config.params);
  const liquidity = poolLiquidityMicroUsd(nets[quote], sol, solUsd);
  if (liquidity < slots[0] * 1_000_000n) refuse("PoolTooShallow");
  if (now - parsed.openTime < slots[3]) refuse("PoolTooYoung");
  const spot = poolSpot(nets[quote], nets[base]);
  const recent = poolRecentAverage(ring, spot, now);
  const unit = poolUnitOf(pool, read) as PoolUnit;
  const symbol = tokenSymbolOf(mint.address, { mint, metadata: read.metadata });
  return { unit, spot, recent, liquidityMicroUsd: liquidity, mint: mint.address, ticker: tickerOf(symbol) };
}

/** The pool's state now: accepted with what the box shows, or the first refusal the program would give. */
export function poolState(pool: FetchedAccount | null, read: PoolAccountsRead | null, ctx: Ctx): PoolState {
  if (!pool) return { ok: false, refusal: "missing" };
  try {
    // A pool the kind cannot read names no accounts (reads.ts): the reader's own refusal of it comes first.
    if (!read) {
      poolQuoteSide(readCpmmPool(pool.owner, pool.data, ctx.mainnetBuild), null);
      return { ok: false, refusal: "PoolQuoteNotAllowed" };
    }
    return { ok: true, pool: check(pool, read, ctx) };
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error.errorName };
    throw error;
  }
}

/** The recent span the program averages over at opening (ten minutes), for the box's words. */
export const RECENT_MINUTES = Number(RECENT_SPAN / 60n);

/** The unit a pool's price is written in, from the pool alone; `null` when the kind does not read it. */
export function poolUnitOf(pool: FetchedAccount | null, read: PoolAccountsRead | null): PoolUnit | null {
  if (!pool || !read) return null;
  try {
    const parsed = readCpmmPool(pool.owner, pool.data);
    const { quote, sol } = poolQuoteSide(parsed, read.usdcMint);
    const base = quote === 0 ? 1 : 0;
    return { quote: sol ? "SOL" : "USDC", quoteDecimals: parsed.decimals[quote], baseDecimals: parsed.decimals[base] };
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** The four addresses a pool-average opening passes after its slots, from the accounts read; `undefined` without. */
export const poolAddresses = (read: PoolAccountsRead | null) =>
  read && read.accounts.length === 4
    ? (read.accounts.map((a) => a.address as Address) as unknown as readonly [Address, Address, Address, Address])
    : undefined;
