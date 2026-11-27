/**
 * Purpose: the reads the SDK makes through any Solana RPC (Kit's `createSolanaRpc`, no paid key, A-5):
 *          an account's owner and bytes, several at once, the cluster's clock from the Clock sysvar
 *          (chain time, never the device's: A-7), the epoch schedule, and the rent-exempt minimum. Its client writes
 *          bigints as plain numbers whatever the page has patched (plain-integers.ts, bug #10). Since the RPC
 *          audit of 2026-11-18: the Clock decoded from bytes a caller read in its own batch (`chainTimeOf`), and the
 *          rent minimum asked once per client and size (`rentOnce`).
 *          Since round 3 (2026-11-23), `rpcFor` can count the methods it sends (rpc-calls.ts).
 * Version: 0.1.3 (round 3: the call count; 0.1.2, RPC audit: `chainTimeOf`, `rentOnce`; 0.1.1, the client immune to a
 *          page's toJSON; 0.1.0, Sprint 05)
 * Sprint:  05 (SDK); bug #10, 2026-11-17; RPC audit, 2026-11-18; RPC round 3, 2026-11-23
 *
 * Read-only: nothing here signs or sends. The Clock sysvar is decoded here (40 bytes: slot, epoch start,
 * epoch, leader schedule epoch, Unix time) because Kit's root does not re-export its sysvar helpers.
 */
import {
  address,
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  getBase64Encoder,
  type Address,
  type createSolanaRpc,
} from "@solana/kit";

import { CLOCK_SYSVAR_ID, EPOCH_SCHEDULE_SYSVAR_ID } from "./constants";
import { Cursor } from "./chain/cursor";
import { epochScheduleFromBytes, type EpochSchedule } from "./chain/epoch";
import { withPlainIntegers } from "./plain-integers";
import type { FetchedAccount } from "./quote";
import { withCallCount, type RpcCalls } from "./rpc-calls";

/** Kit's RPC client, as `createSolanaRpc` returns it. */
export type SolanaRpc = ReturnType<typeof createSolanaRpc>;

/** The cluster's clock, as the program's `Clock::get()` sees it. */
export type ChainTime = { slot: bigint; epoch: bigint; unixTimestamp: bigint };

/**
 * A client for `rpcUrl` (any provider: the point of `recheck` is that it need not be ours): Kit's default transport,
 * its bigint parameters handed over as plain numbers (withPlainIntegers), so an extension's toJSON cannot reach them.
 * With `calls`, every method it sends is counted there (rpc-calls.ts, RPC round 3).
 */
export const rpcFor = (rpcUrl: string, calls?: RpcCalls): SolanaRpc => {
  const base = createDefaultRpcTransport({ url: rpcUrl });
  return createSolanaRpcFromTransport(withPlainIntegers(calls ? withCallCount(base, calls) : base));
};

const base64Bytes = (data: readonly [string, string] | string) =>
  new Uint8Array(getBase64Encoder().encode(Array.isArray(data) ? data[0] : (data as string)));

/** One account's owner and bytes, or `null` when it does not exist. */
export async function fetchRaw(rpc: SolanaRpc, at: Address | string): Promise<FetchedAccount | null> {
  const { value } = await rpc.getAccountInfo(address(at), { encoding: "base64", commitment: "confirmed" }).send();
  return value ? { address: at, owner: value.owner, data: base64Bytes(value.data) } : null;
}

/** Several accounts in one call, in order; `null` for each that does not exist. */
export async function fetchRawMany(rpc: SolanaRpc, at: readonly (Address | string)[]) {
  const { value } = await rpc
    .getMultipleAccounts(
      at.map((a) => address(a)),
      { encoding: "base64", commitment: "confirmed" },
    )
    .send();
  return value.map((account, i) =>
    account ? { address: at[i], owner: account.owner, data: base64Bytes(account.data) } : null,
  ) as (FetchedAccount | null)[];
}

/** The Clock sysvar's bytes as chain time, for a caller that read them in a batch (`getMultipleAccounts`). */
export function chainTimeOf(data: Uint8Array): ChainTime {
  const c = new Cursor(data);
  const slot = c.u64();
  c.skip(8); // epoch_start_timestamp
  const epoch = c.u64();
  c.skip(8); // leader_schedule_epoch
  return { slot, epoch, unixTimestamp: c.i64() };
}

/** The Clock sysvar's slot, epoch and Unix time: the time every public state is computed against. */
export async function readChainTime(rpc: SolanaRpc): Promise<ChainTime> {
  const clock = await fetchRaw(rpc, CLOCK_SYSVAR_ID);
  if (!clock) throw new Error("the Clock sysvar is missing");
  return chainTimeOf(clock.data);
}

/** The EpochSchedule sysvar, which the epoch kinds' opening rule reads. */
export async function readEpochSchedule(rpc: SolanaRpc): Promise<EpochSchedule> {
  const schedule = await fetchRaw(rpc, EPOCH_SCHEDULE_SYSVAR_ID);
  if (!schedule) throw new Error("the EpochSchedule sysvar is missing");
  return epochScheduleFromBytes(schedule.data);
}

/** The rent-exempt minimum of an account of `size` bytes on this cluster (devnet: 5,080 lamports a byte). */
export async function rentExemptMinimum(rpc: SolanaRpc, size: number): Promise<bigint> {
  return BigInt(await rpc.getMinimumBalanceForRentExemption(BigInt(size)).send());
}

const rents = new WeakMap<SolanaRpc, Map<number, Promise<bigint>>>();

/**
 * `rentExemptMinimum`, asked once per client and size for the life of the process: the rate is a cluster parameter
 * that no instruction changes. A failed answer is forgotten, so the next call asks again.
 */
export function rentOnce(rpc: SolanaRpc, size: number): Promise<bigint> {
  const known = rents.get(rpc) ?? rents.set(rpc, new Map()).get(rpc)!;
  const asked = known.get(size);
  if (asked) return asked;
  const answer = rentExemptMinimum(rpc, size).catch((error: unknown) => {
    known.delete(size);
    throw error;
  });
  known.set(size, answer);
  return answer;
}
