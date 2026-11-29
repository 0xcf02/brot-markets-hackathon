/**
 * Purpose: the keeper's batched account reads, moved out of chain.ts unchanged (Sprint 53, lane qs, so chain.ts stays under
 *          200 lines): `fetchMany` (duplicates read once, 100 per `getMultipleAccounts`, at a minimum context slot when
 *          given) and `readAgain` (a step's own reads served from the cycle's batches while nothing was sent since).
 *          chain.ts re-exports them, so every importer keeps its path.
 * Version: 0.1.0
 * Sprint:  07 carry-over (Sprint 06 DoD: batched reads); RPC audit, 2026-11-18; 53 (the split)
 */
import { address, getBase64Encoder } from "@solana/kit";
import type { FetchedAccount, SolanaRpc } from "@brot/sdk/read";

import { sendCount } from "./send";
import type { ChainView } from "./chain";

/** An account as `getMultipleAccounts` returns it: the owner, the bytes and the lamports. */
export type Held = FetchedAccount & { lamports: bigint };

/** The largest `getMultipleAccounts` the RPC accepts. */
export const BATCH = 100;

/** `addresses` (duplicates read once), 100 per call, at `minContextSlot` or later when given (wake-slot.ts). */
export async function fetchMany(
  rpc: SolanaRpc,
  addresses: readonly string[],
  minContextSlot?: bigint,
): Promise<{ accounts: Map<string, Held | null>; calls: number; slot: bigint | null }> {
  const unique = [...new Set(addresses)];
  const accounts = new Map<string, Held | null>();
  let calls = 0;
  let slot: bigint | null = null;
  const bound = minContextSlot === undefined ? {} : { minContextSlot };
  for (let from = 0; from < unique.length; from += BATCH) {
    const chunk = unique.slice(from, from + BATCH);
    const { context, value } = await rpc
      .getMultipleAccounts(
        chunk.map((at) => address(at)),
        { encoding: "base64", commitment: "confirmed", ...bound },
      )
      .send();
    calls++;
    if (context?.slot !== undefined && (slot === null || BigInt(context.slot) > slot)) slot = BigInt(context.slot);
    chunk.forEach((at, i) => {
      const account = value[i];
      accounts.set(
        at,
        account
          ? {
              address: at,
              owner: account.owner,
              data: new Uint8Array(getBase64Encoder().encode(account.data[0])),
              lamports: BigInt(account.lamports),
            }
          : null,
      );
    });
  }
  return { accounts, calls, slot };
}

/**
 * `addresses` as this cycle's batches read them, when they hold every one and this process sent nothing since the
 * view was read; read now otherwise (`fetchMany`). Either way they join the next cycle's head batch.
 */
export async function readAgain(
  rpc: SolanaRpc,
  view: Pick<ChainView, "accounts" | "sentAtRead" | "want"> | null | undefined,
  addresses: readonly string[],
): Promise<{ accounts: ReadonlyMap<string, Held | null>; calls: number }> {
  view?.want?.(addresses);
  const read = view?.accounts;
  const still = read !== undefined && view?.sentAtRead === sendCount();
  if (still && addresses.every((at) => read.has(at))) return { accounts: read, calls: 0 };
  return fetchMany(rpc, addresses);
}

