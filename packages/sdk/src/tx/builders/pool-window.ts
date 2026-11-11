/**
 * Purpose: Brot's copy of a pool-price campaign's pool record (Sprint 43, instructions 51 and 52), built by the Codama
 *          client with the window's PDA and the config derived here: `track_pool_window`, any wallet at the top level
 *          while the campaign is open (the first call creates the window at the payer's rent), and
 *          `close_pool_window`, any wallet once the campaign is settled or closed, the rent back to whoever paid it.
 * Version: 0.0.1
 * Sprint:  43 (the pool-price kind)
 *
 * The builders check nothing a program rule decides: the program refuses a window of another campaign or pool
 * (`PoolWindowMismatch`), a close while the campaign is not settled (`PoolWindowInUse`), and a track by CPI
 * (`TrackNotTopLevel`). The pool's record is the one the pool names (its `observation_key`), which the caller reads.
 */
import { type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { getClosePoolWindowInstruction, getTrackPoolWindowInstruction } from "../../idl/generated/instructions";
import { configAddress, poolWindowAddress } from "../../read/pdas";

/**
 * `track_pool_window`: `payer` scans `campaign`'s pool record into its window `["pool_window", campaign]`; the first
 * call creates the window and pays its rent (464 bytes), which `close_pool_window` returns. `pool` is the campaign's
 * metric account, `record` the pool's own record.
 */
export async function buildTrackPoolWindow(a: {
  payer: TransactionSigner;
  campaign: Address;
  pool: Address;
  record: Address;
}): Promise<Instruction> {
  return getTrackPoolWindowInstruction({
    payer: a.payer,
    campaign: a.campaign,
    window: await poolWindowAddress(a.campaign),
    pool: a.pool,
    record: a.record,
    config: await configAddress(),
  });
}

/** `close_pool_window`: `campaign`'s window closed, every lamport to `payer`, the wallet that paid its rent. */
export async function buildClosePoolWindow(a: { campaign: Address; payer: Address }): Promise<Instruction> {
  return getClosePoolWindowInstruction({
    window: await poolWindowAddress(a.campaign),
    campaign: a.campaign,
    payer: a.payer,
  });
}
