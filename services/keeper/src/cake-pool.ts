/**
 * Purpose: a kind 19 Cake's stake pools (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and 6.3; question 55): in every
 *          epoch from E0 − 1 to E1 the keeper runs a pool's permissionless update when nobody has, once
 *          `UPDATE_WAIT_SLOTS` of the epoch have passed (anyone's cranker usually runs it in the epoch's first minutes,
 *          and the keeper pays only when nobody did) [PROP]; and in E0 and E1, once the pool's update of that epoch has
 *          run, it records the subject's baseline or measure (`cake_record` with the pool after the four slots, the
 *          program's `RecordOutOfWindow` until then). Reads: the pools in one batched read when one is due, and a
 *          pool's validator list only when the keeper updates it, up to `MAX_CRANK_VALIDATORS` (the fix round).
 * Version: 0.2.0 (the fix round: the validators' cap; 0.1.0, the first pass)
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import { address, getBase64Encoder, type Address } from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";

import { cakeRecordIx } from "./cake-ix";
import { landSteps, type StepsResult } from "./cake-land";
import type { What } from "./cake-rules";
import { firstSlotOf } from "./clock-rules";
import type { LandingContext } from "./landing";
import { listBytes, listedValidators, poolKeys, poolUpdateGroups } from "./stake-pool-update";

/** How far into an epoch the keeper waits for anyone else's update: about 4 minutes at devnet's pace [PROP]. */
export const UPDATE_WAIT_SLOTS = 1_000n;
/**
 * The most validators a pool may list for the keeper to crank it [ORCH 2026-11-24, decision 24: the number is the
 * lane's to pick]: 16, four list transactions of five; a devnet pool lists four. Past it the keeper alerts and does not
 * crank (`cake_pool_update_failed`), and anyone's cranker still may.
 */
export const MAX_CRANK_VALIDATORS = 16;

/** Whether the pool's update of the epoch at `slot` is the keeper's to run now. */
export function updateDue(lastUpdateEpoch: bigint, epoch: bigint, slot: bigint): boolean {
  return lastUpdateEpoch < epoch && slot >= firstSlotOf(epoch) + UPDATE_WAIT_SLOTS;
}

async function readSlice(rpc: SolanaRpc, at: Address, length: number): Promise<Uint8Array> {
  const { value } = await rpc
    .getAccountInfo(at, { encoding: "base64", commitment: "confirmed", dataSlice: { offset: 0, length } })
    .send();
  if (!value) throw new Error(`account ${at} not found`);
  return new Uint8Array(getBase64Encoder().encode(value.data[0]));
}

/** The pool's validator list: its header and up to `MAX_CRANK_VALIDATORS` entries, in one read. */
export const readList = (rpc: SolanaRpc, list: Address) => readSlice(rpc, list, listBytes(MAX_CRANK_VALIDATORS));

/** Runs `pool`'s update from its bytes `data` (the keeper's own transactions, simulated first); above the cap, none. */
export async function updatePool(
  ctx: LandingContext,
  pool: string,
  data: Uint8Array,
): Promise<StepsResult | { ok: "wouldSend"; refusal: null }> {
  const keys = poolKeys(data);
  if (!keys) throw new Error(`${pool} is not a stake pool's layout`);
  const list = await readList(ctx.rpc, keys.validatorList);
  const count = list.length >= 9 ? new DataView(list.buffer, list.byteOffset).getUint32(5, true) : 0;
  if (count > MAX_CRANK_VALIDATORS) {
    const detail = `${count} validators, above the keeper's cap of ${MAX_CRANK_VALIDATORS}`;
    return { ok: false, landed: 0, signatures: [], at: 0, refusal: null, detail };
  }
  const listed = listedValidators(list);
  const groups = await poolUpdateGroups(address(pool), keys, listed);
  return landSteps(ctx, "poolUpdate", `pool:${pool}`, groups);
}

/** Records subject `subject`'s `what` from `pool`, in its epoch, once its update ran. */
export async function recordPool(
  ctx: LandingContext,
  cake: Address,
  owner: Address,
  subject: number,
  what: What,
  pool: string,
) {
  const ix = await cakeRecordIx(cake, owner, what, 2 ** subject, [address(pool)]);
  return landSteps(ctx, "cakeRecord", `cake:${cake}:pool:${subject}:${what}`, [[ix]]);
}

/** The last update's epoch of a pool's bytes, `null` for anything else. */
export const lastUpdateOf = (data: Uint8Array) => poolKeys(data)?.lastUpdateEpoch ?? null;
