/**
 * Purpose: the stake pools of question 55 in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.3 sections 3.2, 3.4 and 6.3):
 *          two live devnet SPL stake pools captured on 2026-11-24 (./../fixtures, `stakepool-devnet-*`), written back at
 *          their addresses with the epoch of their last update and the totals that update wrote, at the offsets the
 *          Borsh walk finds (options move them, as `readers/values/stake_pool.rs` walks them); and the clock at an
 *          epoch on mainnet's schedule, 432,000 slots, at a measured pace of 400 ms a slot.
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import { address, type Address } from "@solana/kit";

import { FIXTURES, fixtureBytes, setMainnetEpochSchedule, setRawAccount } from "./readers";
import { clockAt, SLOTS_PER_EPOCH } from "./questions-clock-kit";
import type { World } from "./setup";

export const STAKE_POOL_PROGRAM = address("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
export const POOL_A = { fixture: "stakepool-devnet-azfv", at: address(FIXTURES["stakepool-devnet-azfv"]!.address) };
export const POOL_B = { fixture: "stakepool-devnet-tt3b", at: address(FIXTURES["stakepool-devnet-tt3b"]!.address) };
/** The epoch both pools were last updated in when captured, the tests' current epoch. */
export const E = 1_216n;
export const PACE_MS = 400n;
export const EPOCH_SECS = (SLOTS_PER_EPOCH * PACE_MS) / 1_000n;

/** The offsets of `total_lamports`, `last_update_epoch` and the two `last_epoch_*` fields, by the Borsh walk. */
export function poolOffsets(data: Uint8Array) {
  let at = 1 + 257;
  const total = at;
  at += 16;
  const lastUpdate = at;
  at += 8 + 64;
  const future = () => (data[at++]! === 0 ? 0 : (at += 16));
  const option = () => (data[at++]! === 0 ? 0 : (at += 32));
  future();
  option();
  option();
  at += 32;
  future();
  at += 1;
  option();
  at += 17;
  option();
  at += 16;
  future();
  return { total, lastUpdate, lastSupply: at, lastTotal: at + 8 };
}

/** Writes `pool` back at its address, updated in `epoch` with `total` lamports over `supply` tokens. */
export function setPool(
  w: World,
  pool: { fixture: string; at: Address },
  epoch: bigint,
  total: bigint,
  supply: bigint,
) {
  const data = new Uint8Array(fixtureBytes(pool.fixture));
  const view = new DataView(data.buffer);
  const o = poolOffsets(data);
  view.setBigUint64(o.lastUpdate, epoch, true);
  view.setBigUint64(o.lastSupply, supply, true);
  view.setBigUint64(o.lastTotal, total, true);
  view.setBigUint64(o.total, total, true);
  setRawAccount(w.client, pool.at, data, STAKE_POOL_PROGRAM);
}

/** What `pool`'s captured bytes hold at the `last_epoch_*` offsets. */
export function capturedTotals(pool: { fixture: string }) {
  const data = fixtureBytes(pool.fixture);
  const view = new DataView(data.buffer, data.byteOffset);
  const o = poolOffsets(data);
  return { total: view.getBigUint64(o.lastTotal, true), supply: view.getBigUint64(o.lastSupply, true) };
}

/**
 * The clock `slotsIn` slots into `epoch` at `startUnix + slotsIn × 400 ms`, its epoch's start `startUnix`, on mainnet's
 * schedule. `T` is the start of the tests' epoch `E`.
 */
export function clockInEpoch(w: World, epoch: bigint, slotsIn: bigint, T: bigint) {
  setMainnetEpochSchedule(w.client);
  const start = T + (epoch - E) * EPOCH_SECS;
  clockAt(w, { slot: epoch * SLOTS_PER_EPOCH + slotsIn, epoch, unix: start + (slotsIn * PACE_MS) / 1_000n, start });
}

/** Where epoch `epoch` starts on the tests' pace. */
export const startOf = (epoch: bigint, T: bigint) => T + (epoch - E) * EPOCH_SECS;
