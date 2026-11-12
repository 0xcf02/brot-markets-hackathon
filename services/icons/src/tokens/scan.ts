/**
 * Purpose: the token list's reads (Sprint 43 §7.4), the only part of it that talks to the RPC. Every Raydium CPMM pool
 *          of the cluster quoted in wSOL or the config's USDC: one getProgramAccounts per quote mint and side (the mint
 *          at offset 168 or 200), each slice only the two vaults and the two mints; then each quote vault's balance
 *          (eight bytes); then, for the pools deep enough to list, their whole accounts: the pool, its record, its
 *          token's mint and its Metaplex metadata. Also the config (kind parameters, USDC mint), the SOL/USD account
 *          and the clock. getMultipleAccounts in batches of 100. Nothing here decides: build.ts does, purely.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
import { address, getAddressDecoder, getBase64Encoder, type Address, type Base58EncodedBytes } from "@solana/kit";
import {
  configAddress,
  CPMM_DEVNET_PROGRAM_ID,
  CPMM_PROGRAM_ID,
  decodeGlobalConfig,
  fetchRawMany,
  readChainTime,
  readCpmmPool,
  SOL_USD_ACCOUNT,
  tokenMetadataAddress,
  WSOL_MINT,
  type ChainTime,
  type FetchedAccount,
  type GlobalConfig,
  type SolanaRpc,
} from "@brot/sdk/read";

export const BATCH = 100;
const POOL_LEN = 637n;
const SLICE = { offset: 72, length: 160 } as const; // vault 0, vault 1, the LP mint, mint 0, mint 1
const AMOUNT = { offset: 64, length: 8 } as const;

/** A pool found by its quote mint, before its whole account is read. */
export type Found = { pool: string; quoteVault: string; sol: boolean; base: string; quoteGross: bigint };
/** A pool worth listing, read whole: the pool, its record, its token's mint and metadata (each null when missing). */
export type Read = Found & {
  account: FetchedAccount | null;
  record: FetchedAccount | null;
  mint: FetchedAccount | null;
  metadata: FetchedAccount | null;
};
export type Context = { config: GlobalConfig; solUsd: FetchedAccount | null; clock: ChainTime };

const bytes = (data: readonly [string, string] | string) =>
  new Uint8Array(getBase64Encoder().encode(Array.isArray(data) ? data[0] : (data as string)));
const addressAt = (b: Uint8Array, at: number) => getAddressDecoder().decode(b.subarray(at, at + 32));

async function many(rpc: SolanaRpc, at: readonly string[]): Promise<(FetchedAccount | null)[]> {
  const out: (FetchedAccount | null)[] = [];
  for (let i = 0; i < at.length; i += BATCH) out.push(...(await fetchRawMany(rpc, at.slice(i, i + BATCH))));
  return out;
}

export async function readContext(rpc: SolanaRpc): Promise<Context> {
  const [config, solUsd] = await fetchRawMany(rpc, [await configAddress(), SOL_USD_ACCOUNT]);
  if (!config) throw new Error("the program's config is missing");
  return { config: decodeGlobalConfig(config), solUsd, clock: await readChainTime(rpc) };
}

/** Every CPMM pool quoted in wSOL or `usdc` (one side only), with its quote vault's balance before fees. */
export async function findPools(rpc: SolanaRpc, mainnet: boolean, usdc: string | null): Promise<Found[]> {
  const program = address(mainnet ? CPMM_PROGRAM_ID : CPMM_DEVNET_PROGRAM_ID);
  const quotes = [WSOL_MINT as string, ...(usdc ? [usdc] : [])];
  const found = new Map<string, Omit<Found, "quoteGross">>();
  for (const quote of quotes)
    for (const side of [0, 1] as const) {
      const rows = await rpc
        .getProgramAccounts(program, {
          encoding: "base64",
          commitment: "confirmed",
          dataSlice: SLICE,
          filters: [
            { dataSize: POOL_LEN },
            { memcmp: { offset: side === 0 ? 168n : 200n, bytes: quote as Base58EncodedBytes, encoding: "base58" } },
          ],
        })
        .send();
      for (const row of rows) {
        const b = bytes(row.account.data);
        const mints = [addressAt(b, 96), addressAt(b, 128)];
        const other = mints[side === 0 ? 1 : 0];
        if (quotes.includes(other)) continue; // both sides a quote asset: the reader refuses it (PoolQuoteNotAllowed)
        found.set(row.pubkey, {
          pool: row.pubkey,
          quoteVault: addressAt(b, side === 0 ? 0 : 32),
          sol: quote === WSOL_MINT,
          base: other,
        });
      }
    }
  const pools = [...found.values()];
  const out: Found[] = [];
  for (let i = 0; i < pools.length; i += BATCH) {
    const page = pools.slice(i, i + BATCH);
    const { value } = await rpc
      .getMultipleAccounts(
        page.map((p) => address(p.quoteVault)),
        { encoding: "base64", commitment: "confirmed", dataSlice: AMOUNT },
      )
      .send();
    value.forEach((v, j) => {
      const b = v ? bytes(v.data) : null;
      const gross = b && b.length === 8 ? new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0, true) : 0n;
      out.push({ ...page[j]!, quoteGross: gross });
    });
  }
  return out;
}

/** The whole accounts of `pools`: each pool first, then its record, mint and metadata. */
export async function readPools(rpc: SolanaRpc, pools: readonly Found[], mainnet: boolean): Promise<Read[]> {
  const accounts = await many(
    rpc,
    pools.map((p) => p.pool),
  );
  const records: (Address | string | null)[] = accounts.map((a) => {
    try {
      return a ? readCpmmPool(a.owner, a.data, mainnet).record : null;
    } catch {
      return null;
    }
  });
  const metadata = await Promise.all(pools.map((p) => tokenMetadataAddress(p.base)));
  const wanted = pools.flatMap((p, i) => [records[i] ?? p.pool, p.base, metadata[i]!]);
  const rest = await many(rpc, wanted);
  return pools.map((p, i) => ({
    ...p,
    account: accounts[i] ?? null,
    record: records[i] ? (rest[i * 3] ?? null) : null,
    mint: rest[i * 3 + 1] ?? null,
    metadata: rest[i * 3 + 2] ?? null,
  }));
}
