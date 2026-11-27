/**
 * Purpose: the read API snapshot's one batch read (the RPC credit cut of 2026-11-18): any set of accounts through
 *          `getMultipleAccounts` at `confirmed`, 100 keys a call (the RPC's limit), in order, each with its owner,
 *          lamports and bytes (`null` for one that does not exist), and the slot the first call was answered at. The
 *          first call carries the Clock sysvar and the config, so the slot is theirs. One credit per call on the
 *          shared key, whatever the number of keys up to 100.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18 (the audit's F2)
 */
import { address, getBase64Encoder, type Address } from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";

export type BatchAccount = { owner: Address; lamports: bigint; data: Uint8Array };
export type Batch = { slot: bigint; accounts: (BatchAccount | null)[] };

/** The most keys one `getMultipleAccounts` takes. */
export const BATCH_KEYS = 100;

export async function readBatch(rpc: SolanaRpc, keys: readonly string[]): Promise<Batch> {
  const accounts: (BatchAccount | null)[] = [];
  let slot: bigint | null = null;
  for (let i = 0; i < keys.length; i += BATCH_KEYS) {
    const chunk = keys.slice(i, i + BATCH_KEYS);
    const { context, value } = await rpc
      .getMultipleAccounts(
        chunk.map((k) => address(k)),
        { encoding: "base64", commitment: "confirmed" },
      )
      .send();
    slot ??= BigInt(context.slot);
    for (const a of value)
      accounts.push(
        a
          ? {
              owner: a.owner,
              lamports: BigInt(a.lamports),
              data: new Uint8Array(getBase64Encoder().encode(a.data[0])),
            }
          : null,
      );
  }
  return { slot: slot ?? 0n, accounts };
}
