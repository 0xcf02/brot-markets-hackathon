/**
 * Purpose: the accounts an opening's kind passes after its listed ones, read for A-3 (./prepare-open.ts): a graduation
 *          opening's pool config (the one its pool names: the program refuses any other), and a pool-price opening's
 *          pool record, token mint and two vaults (Sprint 43), as the pool names them. Kinds 9 and 10 pass none.
 * Version: 0.1.0 (moved out of ./prepare-open.ts, which passed 200 lines, unchanged)
 * Sprint:  46 (lane qw); the reads are the sixth kind's and Sprint 43's
 */
import type { Address } from "@solana/kit";

import { ReaderKind } from "../read/constants";
import { takesCurveConfig } from "./builders/opening-accounts";
import { curveConfigOf } from "../read/chain/dbc";
import { poolOpeningAccounts } from "../read/chain/pool-price";
import { epochScheduleFromBytes } from "../read/chain/epoch";
import { CLOCK_SYSVAR_ID, EPOCH_SCHEDULE_SYSVAR_ID } from "../read/constants";
import type { FetchedAccount } from "../read/quote";
import { fetchRaw, type SolanaRpc } from "../read/rpc";
import type { EpochPace } from "../read/validate/cake-create";

/** One account as A-3 reads it: its address, and what it holds (`null`: it does not exist). */
export type ReadAt = { at: Address; account: FetchedAccount | null };

export const readAt = async (rpc: SolanaRpc, at: Address): Promise<ReadAt> => ({
  at,
  account: await fetchRaw(rpc, at),
});

/** The pace `projected_start` reads: the Clock sysvar's epoch start (byte 8) and the EpochSchedule; `null` if either is missing. */
export async function readPace(rpc: SolanaRpc): Promise<EpochPace | null> {
  const [clock, schedule] = await Promise.all([
    fetchRaw(rpc, CLOCK_SYSVAR_ID),
    fetchRaw(rpc, EPOCH_SCHEDULE_SYSVAR_ID),
  ]);
  if (!clock || !schedule) return null;
  const view = new DataView(clock.data.buffer, clock.data.byteOffset, clock.data.byteLength);
  return { epochStartTimestamp: view.getBigInt64(8, true), epochSchedule: epochScheduleFromBytes(schedule.data) };
}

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
  const curveAt = takesCurveConfig(kind) ? curveConfigOf(metric) : null;
  const curve = curveAt ? await readAt(rpc, curveAt) : null;
  const poolAt =
    kind === ReaderKind.PoolPriceAverage && metric ? poolOpeningAccounts(metric.owner, metric.data, usdcMint) : null;
  const pool = poolAt ? await Promise.all(poolAt.map((at) => readAt(rpc, at))) : null;
  return { curve, poolAt, pool };
}
