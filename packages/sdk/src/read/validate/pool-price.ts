/**
 * Purpose: rows 2 and 3 for the pool-price kind (`PoolPriceAverage`), checks 1 to 9 of Sprint 43 section 3.2 in the
 *          program's order, with its errors: the kind's parameters set, the pool trading, its quote, its record,
 *          mint and vaults, its liquidity in US$, its age, a record reaching back ten minutes, the target far enough
 *          from the recent average and the spot, and the window long enough. Mirrors
 *          programs/brot-markets/src/readers/pool_price/{opening,prices}.rs. Returns the gap cap the campaign keeps.
 * Version: 0.1.1 (Sprint 44's fix round: no build refusal on mainnet since T-3b; the owner gate stays)
 * Sprint:  43 (the pool-price kind); 44
 */
import { refuse } from "../errors";
import { Direction } from "../constants";
import { minDistance } from "../chain/price-rules";
import {
  checkPoolMint,
  netOf,
  poolQuoteSide,
  poolVaultAmount,
  readCpmmPool,
  readPoolRecord,
  swapsEnabled,
  type PoolRecord,
} from "../chain/pool-price";

type Fetched = { address: string; owner: string; data: Uint8Array };

export type PoolOpening = {
  pool: Fetched;
  /** The record, the token's mint, vault 0, vault 1, as the opening passes them after its slots. */
  accounts: readonly Fetched[];
  /** The config's eight kind-parameter slots. */
  kindParams: readonly bigint[];
  /** The opening's SOL/USD low end (`price − conf`), or the refusal its read gives. */
  solUsd: () => { price: bigint; exponent: number };
  usdcMint: string | null;
  direction: Direction;
  target: bigint;
  now: bigint;
  entriesCloseAt: bigint;
  deadlineAt: bigint;
  /** The mainnet build: only Raydium's mainnet CPMM program owns a pool it reads (`pool.rs`, `cfg!(feature = "mainnet")`). */
  mainnetBuild: boolean;
};

const RECENT_SPAN = 600n;

/** Slots 0 to 4, each set (`ReaderKindNotOpen` otherwise). */
function params(slots: readonly bigint[]) {
  const [liquidity, distance, window, age, gap] = [0, 1, 2, 3, 4].map((i) => slots[i] ?? 0n);
  if ([liquidity, distance, window, age, gap].some((v) => v === 0n) || distance > 65_535n) refuse("ReaderKindNotOpen");
  return { liquidity, distance: Number(distance), window, age, gap };
}

/** Twice the quote side in micro-dollars: USDC atoms at face, lamports × price × 10^(exponent − 3). */
export function poolLiquidityMicroUsd(quoteNet: bigint, sol: boolean, solUsd: PoolOpening["solUsd"]): bigint {
  if (!sol) return quoteNet * 2n;
  const { price, exponent } = solUsd();
  if (price < 0n) refuse("SolUsdStale");
  const shift = exponent - 3;
  const scale = 10n ** BigInt(Math.abs(shift));
  return (shift >= 0 ? quoteNet * price * scale : (quoteNet * price) / scale) * 2n;
}

/** CPMM's spot price of the token, Q32.32: quote × 2^32 / base (`PoolTooShallow` on an empty base side). */
export function poolSpot(quoteNet: bigint, baseNet: bigint): bigint {
  if (baseNet === 0n) refuse("PoolTooShallow");
  return (quoteNet << 32n) / baseNet;
}

/** Check 7: the recent average over the record's last ten minutes, the newest entry carried to now at the spot. */
export function poolRecentAverage(record: PoolRecord, spot: bigint, now: bigint): bigint {
  const since = now - RECENT_SPAN;
  const entries = record.entries;
  const oldest = entries[0];
  const newest = entries.at(-1);
  if (!oldest || !newest || oldest.stamp > since) refuse("PoolRecordTooShort");
  const from = [...entries].reverse().find((e) => e.stamp <= since);
  if (!from) return refuse("PoolRecordTooShort");
  if (from.stamp === newest.stamp) return spot;
  const change = (newest.cumulative + spot * (now - record.lastUpdate) - from.cumulative) & ((1n << 128n) - 1n);
  return change / (now - from.stamp);
}

/** Check 8: positive, not passed by the spot, at least `bps` beyond both prices on the direction's side. */
export function poolTargetFarEnough(target: bigint, direction: Direction, spot: bigint, recent: bigint, bps: number) {
  if (target <= 0n) refuse("TargetUnreachable");
  const above = direction === Direction.Above;
  if (above ? spot >= target : spot <= target) refuse("TargetAlreadyTouched");
  for (const price of [recent, spot]) {
    const distance = minDistance(price, bps);
    if (above ? target < price + distance : target > price - distance) refuse("TargetTooClose");
  }
}

/** Checks 1 to 9 in order; the gap cap the campaign keeps as `max_age`. */
export function validatePoolOpening(o: PoolOpening): bigint {
  // Sprint 44: T-3b removed the program's `POOL_PRICE_OPENS`; the mainnet build opens kind 7 (its switch decides), and
  // what it still gates is the pool's owner (`pool.rs`: Raydium's devnet program only off mainnet), as below.
  const p = params(o.kindParams);
  const pool = readCpmmPool(o.pool.owner, o.pool.data, o.mainnetBuild);
  if (!swapsEnabled(pool) || pool.openTime > o.now) refuse("PoolNotTrading");
  const { quote, sol } = poolQuoteSide(pool, o.usdcMint);
  const base = quote === 0 ? 1 : 0;
  // The program refuses fewer than four with `NotEnoughAccountKeys`, which has no code: the builder always passes four.
  if (o.accounts.length < 4) throw new RangeError("PoolPriceAverage needs the pool's record, mint and two vaults");
  const [record, mint, vault0, vault1] = o.accounts;
  if (record.address !== pool.record) refuse("PoolRecordMismatch");
  const ring = readPoolRecord(record.owner, record.data, o.pool.address, base === 0, o.mainnetBuild);
  if (mint.address !== pool.mints[base]) refuse("PoolRecordMismatch");
  checkPoolMint(mint.owner, mint.data);
  const net = (side: 0 | 1, vault: Fetched) => {
    if (vault.address !== pool.vaults[side]) refuse("PoolRecordMismatch");
    return netOf(pool, side, poolVaultAmount(vault.owner, vault.data));
  };
  const nets = [net(0, vault0), net(1, vault1)];
  if (poolLiquidityMicroUsd(nets[quote], sol, o.solUsd) < p.liquidity * 1_000_000n) refuse("PoolTooShallow");
  if (o.now - pool.openTime < p.age) refuse("PoolTooYoung");
  const spot = poolSpot(nets[quote], nets[base]);
  poolTargetFarEnough(o.target, o.direction, spot, poolRecentAverage(ring, spot, o.now), p.distance);
  if (o.deadlineAt - o.entriesCloseAt < p.window) refuse("WindowTooShort");
  return p.gap;
}
