/**
 * Purpose: the hand-off of a co-created opening between its two signers with no server between them (V5-PROGRAM-SPEC
 *          section 5.14, path B; Sprint 37b): the creator's half-signed transaction as a text payload (a link's
 *          fragment, which a browser never sends to a server, or a text to copy), and the co-creator's review of it
 *          before its own signature: the summary of the exact bytes read for the co-creator (read-only, not paying),
 *          the creator's signature checked, the creator's nonce still at the value the bytes carry (else it was used or
 *          a newer proposal replaced it), and the simulation of those bytes. `ok` only when all of it passed.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import {
  getBase64Decoder,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  getTransactionEncoder,
  verifySignature,
  type Address,
  type Transaction,
} from "@solana/kit";

import { fetchRaw, type SolanaRpc } from "../read/rpc";
import { decodeNonce } from "./nonce";
import { simulateCompiled, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary, type SummaryContext } from "./summary";

/** The payload's version prefix: a later format gets another, and this reader refuses it. */
export const COSIGN_PREFIX = "b1.";

/** A transaction as payload text: the prefix and its wire bytes in URL-safe base64, unpadded. */
export function encodeCoSign(transaction: Transaction): string {
  const b64 = getBase64Decoder().decode(getTransactionEncoder().encode(transaction));
  return COSIGN_PREFIX + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The transaction a payload carries, or `null` for text that is not one (another version, bad characters, bytes). */
export function decodeCoSign(text: string): Transaction | null {
  const body = text.trim();
  if (!body.startsWith(COSIGN_PREFIX)) return null;
  const b64 = body.slice(COSIGN_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+$/.test(b64) || b64.length > 2_000) return null;
  try {
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return getTransactionDecoder().decode(getBase64Encoder().encode(padded) as Uint8Array) as Transaction;
  } catch {
    return null;
  }
}

export type CoSignReview = {
  ok: boolean;
  summary: MessageSummary;
  /** The fee payer (the creator) signed these exact bytes. */
  creatorSigned: boolean;
  /** The creator's nonce still holds the value these bytes carry: they can still land. */
  nonceCurrent: boolean;
  simulation: Simulation | null;
};

/** Whether the nonce the message's first instruction names still holds the message's lifetime, its authority `payer`. */
async function nonceHolds(rpc: SolanaRpc, bytes: Transaction["messageBytes"], payer: Address | null): Promise<boolean> {
  let compiled;
  try {
    compiled = getCompiledTransactionMessageDecoder().decode(bytes);
  } catch {
    return false;
  }
  const first = "instructions" in compiled ? compiled.instructions[0] : undefined;
  const at = first?.accountIndices?.[0];
  const account = at === undefined ? undefined : compiled.staticAccounts[at];
  const nonce = account ? decodeNonce(await fetchRaw(rpc, account)) : null;
  return nonce !== null && nonce.authority === payer && nonce.value === compiled.lifetimeToken;
}

/** The co-creator's review of `transaction` before its wallet signs it (module documentation). */
export async function reviewCoSign(a: {
  rpc: SolanaRpc;
  transaction: Transaction;
  cosigner: Address;
  context?: SummaryContext;
}): Promise<CoSignReview> {
  const bytes = a.transaction.messageBytes;
  const summary = summarizeMessage(bytes, { cosigner: a.cosigner, context: a.context });
  const payer = summary.feePayer;
  const signature = payer ? a.transaction.signatures[payer] : null;
  let creatorSigned = false;
  if (payer && signature) {
    creatorSigned = await verifySignature(await getPublicKeyFromAddress(payer), signature, bytes).catch(() => false);
  }
  // The nonce the bytes advance first, when the summary could read them at all (it refuses what does not decode).
  const nonceCurrent = summary.feePayer !== null && (await nonceHolds(a.rpc, bytes, payer));
  const simulation =
    summary.trusted && creatorSigned && nonceCurrent ? await simulateCompiled(a.rpc, a.transaction) : null;
  const ok = summary.trusted && creatorSigned && nonceCurrent && simulation?.ok === true;
  return { ok, summary, creatorSigned, nonceCurrent, simulation };
}
