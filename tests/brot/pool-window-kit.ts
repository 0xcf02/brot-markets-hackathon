/**
 * Purpose: the test kit's pool window (Sprint 43, the pool-price kind): `PoolWindow`'s layout field by field in the
 *          order of programs/brot-markets/src/state/pool_window.rs, its PDA `["pool_window", campaign]` derived here
 *          apart from the SDK, and `track_pool_window` (51) and `close_pool_window` (52) built by hand in the slot
 *          order of instructions/interface.rs. tests/brot/idl.test.ts compares them with the IDL.
 * Version: 0.0.1
 * Sprint:  43 (the pool-price kind)
 */
import { getAddressEncoder, getProgramDerivedAddress, type Address, type TransactionSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import type { Layout } from "./layouts";
import * as P from "./program";

/** `PoolWindow`, 464 bytes: the header, the masks, four keys, the scan's mark, twelve edges and the reserve. */
export const POOL_WINDOW: Layout = [
  ["tag", "u8"],
  ["version", "u8"],
  ["bump", "u8"],
  ["base_is_token0", "u8"],
  ["lost", "u8"],
  ["edges_mask", "u16"],
  ["quiet_mask", "u16"],
  ["campaign", "pubkey"],
  ["pool", "pubkey"],
  ["record", "pubkey"],
  ["payer", "pubkey"],
  ["scanned_until", "i64"],
  ["edge_cumulative", { array: "u128", len: 12 }],
  ["edge_stamp", { array: "i64", len: 12 }],
  ["_reserved", { bytes: 31 }],
];

const key = (a: Address) => getAddressEncoder().encode(a);

/** `["pool_window", campaign]`: Brot's copy of a pool-price campaign's pool record. */
export const poolWindowPda = async (campaign: Address) =>
  (
    await getProgramDerivedAddress({
      programAddress: P.PROGRAM_ID,
      seeds: ["pool_window", key(campaign)],
    })
  )[0];

/** `track_pool_window`: payer (writable signer), campaign, window, pool, record, config, System Program, events. */
export async function trackPoolWindowIx(
  payer: TransactionSigner,
  campaign: Address,
  pool: Address,
  record: Address,
  over: { window?: Address; config?: Address } = {},
) {
  const window = over.window ?? (await poolWindowPda(campaign));
  const accounts = [signer(payer, true), rw(campaign), rw(window), ro(pool), ro(record)];
  accounts.push(ro(over.config ?? (await P.configPda())), ro(P.SYSTEM_PROGRAM_ID));
  return ix([...accounts, ...eventSlots()], data(P.IX.TRACK_POOL_WINDOW));
}

/** `close_pool_window`: window (writable), campaign, the payer who receives the rent (writable), events. */
export async function closePoolWindowIx(campaign: Address, payer: Address, over: { window?: Address } = {}) {
  const window = over.window ?? (await poolWindowPda(campaign));
  return ix([rw(window), ro(campaign), rw(payer), ...eventSlots()], data(P.IX.CLOSE_POOL_WINDOW));
}
