/**
 * Purpose: the transaction message a prepared instruction is simulated and signed in: one instruction, the
 *          signer paying, the cluster's latest blockhash (or, since Sprint 37b, the payer's durable nonce). The
 *          network fee a debit shows is the summary's, read from the compiled message (`summarizeMessage`).
 * Version: 0.1.2 (37b: `messageOnNonce`)
 * Sprint:  05 (SDK); 37b
 */
import {
  appendTransactionMessageInstruction,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageLifetimeUsingDurableNonce,
  type Address,
  type Instruction,
  type Nonce,
  type TransactionSigner,
} from "@solana/kit";

import type { SolanaRpc } from "../read/rpc";
import type { ReadyMessage } from "./simulate";

/** A message from one instruction, paid by `payer`, with the cluster's latest blockhash. */
export async function messageFor(rpc: SolanaRpc, payer: TransactionSigner, ix: Instruction): Promise<ReadyMessage> {
  const { value } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(value, m),
    (m) => appendTransactionMessageInstruction(ix, m),
  );
}

/** The nonce a message lives on instead of a blockhash: the payer's co-signing nonce and its current value. */
export type NonceLifetime = { account: Address; value: string };

/**
 * Sprint 37b: a message on the payer's durable nonce (./nonce.ts) instead of a blockhash, for a transaction a second
 * signer signs later: Kit puts the nonce's `AdvanceNonceAccount` first, its authority the payer.
 */
export function messageOnNonce(payer: TransactionSigner, ix: Instruction, nonce: NonceLifetime): ReadyMessage {
  const lifetime = {
    nonce: nonce.value as Nonce,
    nonceAccountAddress: nonce.account,
    nonceAuthorityAddress: payer.address,
  };
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingDurableNonce(lifetime, m),
    (m) => appendTransactionMessageInstruction(ix, m),
  ) as unknown as ReadyMessage;
}
