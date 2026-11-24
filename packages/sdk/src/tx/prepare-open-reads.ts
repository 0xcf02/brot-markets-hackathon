/**
 * Purpose: the accounts an opening's kind passes after its listed ones, read for A-3 (./prepare-open.ts): a graduation
 *          opening's pool config (the one its pool names: the program refuses any other), and a pool-price opening's
 *          pool record, token mint and two vaults (Sprint 43), as the pool names them. Kinds 9 and 10 pass none.
 * Version: 0.1.0 (moved out of ./prepare-open.ts, which passed 200 lines, unchanged)
 * Sprint:  46 (lane qw); the reads are the sixth kind's and Sprint 43's
 */
import type { Address } from "@solana/kit";

import { ReaderKind } from "../read/constants";
import { curveConfigOf } from "../read/chain/dbc";
import { poolOpeningAccounts } from "../read/chain/pool-price";
import type { FetchedAccount } from "../read/quote";
import { fetchRaw, type SolanaRpc } from "../read/rpc";

/** One account as A-3 reads it: its address, and what it holds (`null`: it does not exist). */
export type ReadAt = { at: Address; account: FetchedAccount | null };

export const readAt = async (rpc: SolanaRpc, at: Address): Promise<ReadAt> => ({
  at,
  account: await fetchRaw(rpc, at),
});

/** The kind's accounts after the listed ones: the curve config, or the pool's four; neither for the other kinds. */
export async function kindAccountsOf(
  rpc: SolanaRpc,
  kind: number,
  metric: FetchedAccount | null,
  usdcMint: Address | null,
): Promise<{
  curve: ReadAt | null;
  poolAt: readonly [Address, Address, Address, Address] | null;
  pool: ReadAt[] | null;
}> {
  const curveAt = kind === ReaderKind.DbcGraduated ? curveConfigOf(metric) : null;
  const curve = curveAt ? await readAt(rpc, curveAt) : null;
  const poolAt =
    kind === ReaderKind.PoolPriceAverage && metric ? poolOpeningAccounts(metric.owner, metric.data, usdcMint) : null;
  const pool = poolAt ? await Promise.all(poolAt.map((at) => readAt(rpc, at))) : null;
  return { curve, poolAt, pool };
}
