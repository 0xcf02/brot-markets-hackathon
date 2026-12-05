/**
 * Purpose: the transaction message a prepared instruction is simulated and signed in: one instruction, the
 *          signer paying, the cluster's latest blockhash (or, since Sprint 37b, the payer's durable nonce). The
 *          network fee a debit shows is the summary's, read from the compiled message (`summarizeMessage`).
 * Version: 0.1.3 (Sprint 56: instructions ahead of the one; 0.1.2, 37b: `messageOnNonce`)
 * Sprint:  05 (SDK); 37b
 */
import {
  appendTransactionMessageInstructions,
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
import { openingComputeLimit } from "./opening-budget";
import type { ReadyMessage } from "./simulate";

/**
 * A message from one instruction, paid by `payer`, with the cluster's latest blockhash; `before` (Sprint 56: an opening's compute-unit limit,
 * ./opening-budget.ts) goes ahead of it.
 */
export async function messageFor(
  rpc: SolanaRpc,
  payer: TransactionSigner,
  ix: Instruction,
  before: readonly Instruction[] = [],
): Promise<ReadyMessage> {
  const { value } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(value, m),
    (m) => appendTransactionMessageInstructions([...before, ix], m),
  );
}

/** The nonce a message lives on instead of a blockhash: the payer's co-signing nonce and its current value. */
export type NonceLifetime = { account: Address; value: string };

/**
 * Sprint 37b: a message on the payer's durable nonce (./nonce.ts) instead of a blockhash, for a transaction a second
 * signer signs later: Kit puts the nonce's `AdvanceNonceAccount` first, its authority the payer.
 */
export function messageOnNonce(
  payer: TransactionSigner,
  ix: Instruction,
  nonce: NonceLifetime,
  before: readonly Instruction[] = [],
): ReadyMessage {
  const lifetime = {
    nonce: nonce.value as Nonce,
    nonceAccountAddress: nonce.account,
    nonceAuthorityAddress: payer.address,
  };
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingDurableNonce(lifetime, m),
    (m) => appendTransactionMessageInstructions([...before, ix], m),
  ) as unknown as ReadyMessage;
}

/**
 * An opening's message (Sprint 56, ./opening-budget.ts): the opening behind its `SetComputeUnitLimit`, on the latest blockhash or on the payer's
 * durable nonce (a co-created opening). The cost of an opening grows with its feed's place in the compiled list, so a paid opening prepared here
 * goes with the limit. The other two instructions that read the list, the credit opening (the site's `prepareCreditOpening`) and the house's
 * (the keeper's landing, `scripts/team/open.ts`), put `openingComputeLimit()` in front of theirs themselves; the raw builders add none.
 */
export async function openingMessage(
  rpc: SolanaRpc,
  payer: TransactionSigner,
  ix: Instruction,
  nonce?: NonceLifetime,
): Promise<ReadyMessage> {
  const before = [openingComputeLimit()];
  return nonce ? messageOnNonce(payer, ix, nonce, before) : messageFor(rpc, payer, ix, before);
}
