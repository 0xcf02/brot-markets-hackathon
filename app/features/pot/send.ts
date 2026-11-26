/**
 * Purpose: a prepared pot transaction to the chain, without React (Sprint 50): the transaction the wallet receives is exactly
 *          the message bytes the SDK's summary read, still unsigned (the review is drawn from them, never from a form), and
 *          its landing is watched by polling its signature until it is confirmed, it fails, or its blockhash is past its
 *          last valid height. The wallet signs and sends; the site never holds a key. Shared by a join and an opening.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import type { SolanaRpc } from "@brot/sdk/read";

const POLL_MS = 1_500;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Prepared = {
  transaction: { messageBytes: Uint8Array | ArrayLike<number> };
  message: { lifetimeConstraint: object };
};

/** The transaction the wallet receives: exactly the message bytes the summary read, still unsigned. */
export const walletTransaction = (ready: Prepared): VersionedTransaction =>
  new VersionedTransaction(VersionedMessage.deserialize(new Uint8Array(ready.transaction.messageBytes)));

/** The wallet the message is for: its fee payer, the first account of the message (the signer of a join or an opening). */
export const signerOf = (ready: Prepared): string => walletTransaction(ready).message.staticAccountKeys[0]!.toBase58();

/** The last block height the prepared blockhash is good for; `null` for a durable nonce. */
export function lastValidOf(ready: Prepared): bigint | null {
  const lifetime = ready.message.lifetimeConstraint as { lastValidBlockHeight?: bigint };
  return lifetime.lastValidBlockHeight ?? null;
}

/** Polls `signature` to its end: `landed`, or `failed` (an error on chain, or the blockhash expired). */
export async function watchSignature(
  rpc: SolanaRpc,
  signature: string,
  limit: bigint | null,
): Promise<"landed" | "failed"> {
  for (;;) {
    const status = (await rpc.getSignatureStatuses([signature as never]).send()).value[0];
    if (status?.err) return "failed";
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized"))
      return "landed";
    const height = await rpc.getBlockHeight({ commitment: "confirmed" }).send();
    if (limit !== null && height > limit) return "failed";
    await sleep(POLL_MS);
  }
}
