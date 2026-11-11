/**
 * Purpose: a transaction's SPL Token `TransferChecked` (instruction 12) as the indexer reads them (Sprint 37 lane s37a;
 *          moved out of token-moves.ts in the fix round): each with its top-level instruction and its own place among
 *          that instruction's inner ones, so a payout's transfer is taken only inside the program's own call, before
 *          its event and after the program's previous event of that instruction; and a wallet's ATA, derived here
 *          since the indexer imports only the SDK's read half.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a, the fix round)
 */
import { getAddressEncoder, getBase58Encoder, getProgramDerivedAddress } from "@solana/kit";
import { accountKeysOf, ATA_PROGRAM_ID, SPL_TOKEN_PROGRAM_ID, type RpcTransaction } from "@brot/sdk/read";

export type Transfer = {
  ixIndex: number;
  innerIndex: number;
  source: string;
  mint: string;
  destination: string;
  amount: bigint;
};

const TRANSFER_CHECKED = 12;

/** Every `TransferChecked` of the SPL Token program among the transaction's inner instructions. */
export function transfersOf(tx: RpcTransaction): Transfer[] {
  const keys = accountKeysOf(tx);
  const out: Transfer[] = [];
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const [innerIndex, ix] of group.instructions.entries()) {
      if (!("programIdIndex" in ix) || keys[ix.programIdIndex] !== SPL_TOKEN_PROGRAM_ID) continue;
      let data: Uint8Array;
      try {
        data = new Uint8Array(getBase58Encoder().encode(ix.data));
      } catch {
        continue;
      }
      if (data.length !== 10 || data[0] !== TRANSFER_CHECKED || ix.accounts.length < 4) continue;
      const amount = new DataView(data.buffer, data.byteOffset).getBigUint64(1, true);
      const [source, mint, destination] = ix.accounts.slice(0, 3).map((i) => keys[i]!);
      const ixIndex = Number(group.index);
      out.push({ ixIndex, innerIndex, source: source!, mint: mint!, destination: destination!, amount });
    }
  }
  return out;
}

const encoder = getAddressEncoder();

/** `owner`'s ATA for `mint` under the SPL Token program. */
export async function ataOf(owner: string, mint: string): Promise<string> {
  const seeds = [encoder.encode(owner as never), encoder.encode(SPL_TOKEN_PROGRAM_ID), encoder.encode(mint as never)];
  return (await getProgramDerivedAddress({ programAddress: ATA_PROGRAM_ID, seeds }))[0];
}
