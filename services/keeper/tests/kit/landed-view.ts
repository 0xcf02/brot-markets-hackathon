/**
 * Purpose: a transaction LiteSVM landed, as a node's `getTransaction` (json) answer holds it (Sprint 48's fix round, red
 *          team L2): its signature, its static account keys, its top-level instructions (`programIdIndex`, `accounts`,
 *          base58 `data`) and its inner instructions, each group under its top-level index. The keeper's in-process
 *          RPC records its landed transactions so (kit/litesvm-rpc.ts), so stage 1's second proof source
 *          (src/stage1-proofs.ts: the proofs a Cake's own `cake_record`s named) runs on it; the indexer's test on the
 *          binary's own Cake bytes ingests one.
 * Version: 0.1.0
 * Sprint:  48 (lane qs, the fix round: moved out of litesvm-rpc.ts, which kept the account keys only)
 */
import { getBase58Decoder, getCompiledTransactionMessageDecoder, type ReadonlyUint8Array } from "@solana/kit";
import type { RpcTransaction } from "@brot/sdk/read";

type Inner = { instruction(): { programIdIndex(): number; accounts(): Uint8Array; data(): Uint8Array } };
type Compiled = {
  staticAccounts: string[];
  instructions: { programAddressIndex: number; accountIndices?: number[]; data?: ReadonlyUint8Array }[];
};

/** The view of `messageBytes` landed with LiteSVM's `result`, at `slot` (and `blockTime` when the test gives one). */
export function landedView(
  signature: string,
  messageBytes: ReadonlyUint8Array,
  result: unknown,
  at: { slot: bigint; blockTime?: bigint },
): RpcTransaction {
  const b58 = getBase58Decoder();
  const compiled = getCompiledTransactionMessageDecoder().decode(messageBytes) as unknown as Compiled;
  const instructions = compiled.instructions.map((ix) => ({
    programIdIndex: ix.programAddressIndex,
    accounts: Array.from(ix.accountIndices ?? []),
    data: b58.decode(ix.data ?? new Uint8Array()),
  }));
  const innerInstructions = (result as { innerInstructions(): Inner[][] })
    .innerInstructions()
    .map((list, index) => ({
      index,
      instructions: list.map((item) => {
        const ix = item.instruction();
        return {
          programIdIndex: ix.programIdIndex(),
          accounts: Array.from(ix.accounts()),
          data: b58.decode(ix.data()),
        };
      }),
    }))
    .filter((group) => group.instructions.length > 0);
  return {
    slot: at.slot,
    ...(at.blockTime === undefined ? {} : { blockTime: at.blockTime }),
    transaction: { signatures: [signature], message: { accountKeys: compiled.staticAccounts, instructions } },
    meta: { err: null, innerInstructions },
  } as unknown as RpcTransaction;
}
