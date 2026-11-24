/**
 * Purpose: the stake pools of question 55 in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.3 sections 3.2, 3.4 and 6.3):
 *          two live devnet SPL stake pools captured on 2026-11-24 (./../fixtures, `stakepool-devnet-*`), written back at
 *          their addresses with the epoch of their last update and the totals that update wrote, at the offsets the
 *          Borsh walk finds (options move them, as `readers/values/stake_pool.rs` walks them); and the clock at an
 *          epoch on mainnet's schedule, 432,000 slots, at a measured pace of 400 ms a slot; a world of question 55 and
 *          more pools at new addresses (copies of A's bytes) for the largest shapes.
 * Version: 0.2.0 (Sprint 47's fix round: `poolWorld`, `morePools`, a pool under another owner, SOL/USD at the clock)
 * Sprint:  47 (the Cake and kind 19)
 */
import { address, generateKeyPairSigner, getAddressEncoder, type Address } from "@solana/kit";

import * as P from "./program";
import { cakeWorld, Format, onGrid, type CakeAsk, type Subject } from "./questions-cake-kit";
import { FIXTURES, fixtureBytes, setMainnetEpochSchedule, setRawAccount } from "./readers";
import { clockAt, SLOTS_PER_EPOCH } from "./questions-clock-kit";
import { now, setPriceAccount, type World } from "./setup";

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

/** Writes `pool` back at its address, updated in `epoch` with `total` lamports over `supply` tokens, under `owner`. */
export function setPool(
  w: World,
  pool: { fixture: string; at: Address },
  epoch: bigint,
  total: bigint,
  supply: bigint,
  owner: Address = STAKE_POOL_PROGRAM,
) {
  const data = new Uint8Array(fixtureBytes(pool.fixture));
  const view = new DataView(data.buffer);
  const o = poolOffsets(data);
  view.setBigUint64(o.lastUpdate, epoch, true);
  view.setBigUint64(o.lastSupply, supply, true);
  view.setBigUint64(o.lastTotal, total, true);
  view.setBigUint64(o.total, total, true);
  setRawAccount(w.client, pool.at, data, owner);
}

type Pool = { fixture: string; at: Address };
const bytesOf = (a: Address) => Buffer.from(getAddressEncoder().encode(a) as Uint8Array);
/** `pools` by their addresses' bytes, as a Cake orders its subjects. */
export const sorted = <T extends Pool>(pools: T[]) =>
  [...pools].sort((x, y) => Buffer.compare(bytesOf(x.at), bytesOf(y.at)));

/** `n` pools at new addresses, copies of A's bytes updated in `epoch` with A's captured totals, in subject order. */
export async function morePools(w: World, n: number, epoch: bigint): Promise<Pool[]> {
  const a = capturedTotals(POOL_A);
  const pools: Pool[] = [];
  for (let i = 0; i < n; i++) pools.push({ fixture: POOL_A.fixture, at: (await generateKeyPairSigner()).address });
  for (const p of pools) setPool(w, p, epoch, a.total, a.supply);
  return sorted(pools);
}

/** SOL/USD republished at the clock's time and slot (a join reads it). */
export function freshSolUsd(w: World) {
  const clock = w.client.svm.getClock();
  const fresh = { publishTime: clock.unixTimestamp - 5n, postedSlot: clock.slot };
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", fresh);
}

/**
 * Question 55's world: the clock at slot 100,000 of epoch E, both pools updated in E, `order` the two pools in subject
 * order, and `ask` a duel on `subjects` over E0 = E + 1 and E1 = E + 3, its deadline on the grid inside E1's span.
 */
export async function poolWorld() {
  const w = await cakeWorld();
  const T = now(w.client) - 40_000n;
  clockInEpoch(w, E, 100_000n, T);
  for (const p of [POOL_A, POOL_B]) setPool(w, p, E, capturedTotals(p).total, capturedTotals(p).supply);
  const ask = (subjects: Subject[], over: Partial<CakeAsk> = {}): CakeAsk => ({
    format: Format.Duel,
    subjects,
    deadlineAt: onGrid(T + 650_000n),
    epochStart: E + 1n,
    epochEnd: E + 3n,
    ...over,
  });
  return { w, T, order: sorted([POOL_A, POOL_B]), ask };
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
