/**
 * Purpose: the Raydium CPMM accounts the pool-price kind (`PoolPriceAverage`) reads, parsed the way the program
 *          parses them, owner first: the pool (its vaults, mints, record, status, decimals, fees owed, open time), its
 *          price record (the ring of 100 entries in time order, the token's cumulative price, the last update), the
 *          token's mint (classic, or Token-2022 with only its name and icon, no authority) and a vault's balance.
 *          Mirrors programs/brot-markets/src/readers/pool_price/{pool,record,mint}.rs.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 *
 * Each refuses with the reader's own errors, in the program's order. Offsets from `raydium-io/raydium-cp-swap` at
 * `3d69122`, pinned by the program's host tests on the captured mainnet accounts.
 */
import { getAddressDecoder, type Address } from "@solana/kit";

import { refuse } from "../errors";
import { bytesEqual } from "../bytes";
import {
  CPMM_DEVNET_PROGRAM_ID,
  CPMM_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  WSOL_MINT,
} from "../constants";
import { Cursor } from "./cursor";

const POOL_LEN = 637;
const POOL_DISCRIMINATOR = [0xf7, 0xed, 0xe3, 0xf5, 0xd7, 0xc3, 0xde, 0x46] as const;
const RECORD_LEN = 4_075;
const RECORD_DISCRIMINATOR = [0x7a, 0xae, 0xc5, 0x35, 0x81, 0x09, 0xa5, 0x84] as const;
export const RING_LEN = 100;
const SWAP_DISABLED_BIT = 0b100;

/** What the reader takes from a pool (`CpmmPool`). */
export type CpmmPool = {
  /** The pool's fee config and its token programs: not read by the program's checks, needed to build a swap. */
  ammConfig: Address;
  tokenPrograms: [Address, Address];
  vaults: [Address, Address];
  mints: [Address, Address];
  record: Address;
  status: number;
  decimals: [number, number];
  /** Protocol, fund and creator fees owed per side, still inside the vaults. */
  fees: [bigint, bigint];
  openTime: bigint;
};
/** One ring entry: its stamp and the token's cumulative price (Q32.32 quote per base, times seconds, wrapping). */
export type PoolEntry = { stamp: bigint; cumulative: bigint };
export type PoolRecord = { entries: PoolEntry[]; lastUpdate: bigint };

const decodeAddress = (bytes: Uint8Array): Address => getAddressDecoder().decode(bytes);
const U64 = (1n << 64n) - 1n;

/** CPMM's mainnet program, or on a devnet build also its devnet one (`cpmm_owner`). */
export const cpmmOwner = (owner: string, mainnetBuild: boolean): boolean =>
  owner === CPMM_PROGRAM_ID || (!mainnetBuild && owner === CPMM_DEVNET_PROGRAM_ID);

/** A CPMM `PoolState` (`read_pool`). */
export function readCpmmPool(owner: string, data: Uint8Array, mainnetBuild = false): CpmmPool {
  if (!cpmmOwner(owner, mainnetBuild)) refuse("ReaderWrongOwner");
  if (data.length !== POOL_LEN) refuse("ReaderBadLayout");
  const c = new Cursor(data);
  if (!bytesEqual(c.take(8), POOL_DISCRIMINATOR)) refuse("ReaderBadLayout");
  const ammConfig = decodeAddress(c.take(32));
  c.skip(32);
  const vaults: [Address, Address] = [decodeAddress(c.take(32)), decodeAddress(c.take(32))];
  c.skip(32);
  const mints: [Address, Address] = [decodeAddress(c.take(32)), decodeAddress(c.take(32))];
  const tokenPrograms: [Address, Address] = [decodeAddress(c.take(32)), decodeAddress(c.take(32))];
  const record = decodeAddress(c.take(32));
  c.skip(1);
  const status = c.u8();
  c.skip(1);
  const decimals: [number, number] = [c.u8(), c.u8()];
  c.skip(8);
  const [protocol0, protocol1, fund0, fund1] = [c.u64(), c.u64(), c.u64(), c.u64()];
  const openTime = c.u64();
  c.skip(16);
  const [creator0, creator1] = [c.u64(), c.u64()];
  const sum = (a: bigint, b: bigint, d: bigint) => {
    const total = a + b + d;
    if (total > U64) refuse("ReaderBadLayout");
    return total;
  };
  const fees: [bigint, bigint] = [sum(protocol0, fund0, creator0), sum(protocol1, fund1, creator1)];
  return { ammConfig, tokenPrograms, vaults, mints, record, status, decimals, fees, openTime };
}

export const swapsEnabled = (pool: CpmmPool): boolean => (pool.status & SWAP_DISABLED_BIT) === 0;

/** A vault's amount less the fees owed on its side (`CpmmPool::net`). */
export function netOf(pool: CpmmPool, side: 0 | 1, vaultAmount: bigint): bigint {
  const net = vaultAmount - pool.fees[side];
  if (net < 0n) refuse("ReaderBadLayout");
  return net;
}

/** The pool's record (`read_record`), `baseIsToken0` choosing the cumulative that prices the token. */
export function readPoolRecord(
  owner: string,
  data: Uint8Array,
  pool: string,
  baseIsToken0: boolean,
  mainnetBuild = false,
): PoolRecord {
  if (!cpmmOwner(owner, mainnetBuild)) refuse("ReaderWrongOwner");
  if (data.length !== RECORD_LEN) refuse("ReaderBadLayout");
  const c = new Cursor(data);
  if (!bytesEqual(c.take(8), RECORD_DISCRIMINATOR) || !c.flag()) refuse("ReaderBadLayout");
  const newest = c.u16();
  if (newest >= RING_LEN) refuse("ReaderBadLayout");
  if (decodeAddress(c.take(32)) !== pool) refuse("PoolRecordMismatch");
  const entries: PoolEntry[] = [];
  for (let step = 1; step <= RING_LEN; step++) {
    const e = new Cursor(data.slice(43 + ((newest + step) % RING_LEN) * 40));
    const stamp = e.u64();
    const [token0, token1] = [e.u128(), e.u128()];
    if (stamp === 0n) continue;
    if (stamp > (1n << 63n) - 1n) refuse("ReaderBadLayout");
    const previous = entries.at(-1);
    if (previous && stamp <= previous.stamp) refuse("ReaderBadLayout");
    entries.push({ stamp, cumulative: baseIsToken0 ? token0 : token1 });
  }
  const lastUpdate = new Cursor(data.slice(4_043)).u64();
  const newestEntry = entries.at(-1);
  if (lastUpdate > (1n << 63n) - 1n || (newestEntry && newestEntry.stamp > lastUpdate)) refuse("ReaderBadLayout");
  return { entries, lastUpdate };
}

/** Check 4 (`check_mint`): classic, or Token-2022 with only MetadataPointer (18) and TokenMetadata (19), no authority. */
export function checkPoolMint(owner: string, data: Uint8Array): void {
  const classic = owner === SPL_TOKEN_PROGRAM_ID;
  if (!classic && owner !== TOKEN_2022_PROGRAM_ID) refuse("PoolMintNotAllowed");
  if (data.length < 82 || (classic && data.length !== 82)) refuse("PoolMintNotAllowed");
  if (data.length > 82) {
    if (data[165] !== 1) refuse("PoolMintNotAllowed");
    const c = new Cursor(data);
    c.skip(166);
    while (c.position < data.length) {
      const kind = c.u16();
      if (kind === 0) break;
      if (kind !== 18 && kind !== 19) refuse("PoolMintNotAllowed");
      try {
        c.skip(c.u16());
      } catch {
        refuse("PoolMintNotAllowed");
      }
    }
  }
  const c = new Cursor(data);
  const option = () => {
    const tag = c.u32();
    c.skip(32);
    if (tag > 1) refuse("ReaderBadLayout");
    return tag === 1;
  };
  const mintAuthority = option();
  c.skip(9);
  if (c.u8() !== 1) refuse("ReaderBadLayout");
  if (mintAuthority || option()) refuse("PoolMintAuthorityLive");
}

/** A vault's balance (`vault_amount`): a token program's account of at least 165 bytes. */
export function poolVaultAmount(owner: string, data: Uint8Array): bigint {
  if (owner !== SPL_TOKEN_PROGRAM_ID && owner !== TOKEN_2022_PROGRAM_ID) refuse("ReaderWrongOwner");
  if (data.length < 165) refuse("ReaderBadLayout");
  return new Cursor(data.slice(64)).u64();
}

/** Which side quotes the pool and whether it is SOL (`quote_side`): wSOL (9) or the config's USDC (6), one side. */
export function poolQuoteSide(pool: CpmmPool, usdcMint: string | null): { quote: 0 | 1; sol: boolean } {
  const quoteOf = (side: 0 | 1): boolean | null => {
    if (pool.mints[side] === WSOL_MINT && pool.decimals[side] === 9) return true;
    if (usdcMint && pool.mints[side] === usdcMint && pool.decimals[side] === 6) return false;
    return null;
  };
  const [q0, q1] = [quoteOf(0), quoteOf(1)];
  if (q0 !== null && q1 === null) return { quote: 0, sol: q0 };
  if (q0 === null && q1 !== null) return { quote: 1, sol: q1 };
  return refuse("PoolQuoteNotAllowed");
}

/**
 * The four accounts a pool-price opening passes after its slots (`POOL_OPENING_ACCOUNTS`): the pool's record, its
 * token's mint (the side that is not the quote), vault 0, vault 1; `null` when the pool is not one the kind reads.
 */
export function poolOpeningAccounts(
  owner: string,
  data: Uint8Array,
  usdcMint: string | null,
): [Address, Address, Address, Address] | null {
  try {
    const pool = readCpmmPool(owner, data);
    const { quote } = poolQuoteSide(pool, usdcMint);
    return [pool.record, pool.mints[quote === 0 ? 1 : 0], pool.vaults[0], pool.vaults[1]];
  } catch {
    return null;
  }
}
