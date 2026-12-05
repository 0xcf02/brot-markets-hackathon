/**
 * Purpose: a transaction sent, landed and read back for the ops scripts, with its custom error code, its logs and the program's
 *          events decoded by the SDK (decoder rules of TP 3.4.14); `expectOk` and `expectRefusal` over the result. Moved out of
 *          ./rpc.ts (which re-exports it) when that file passed 200 lines (Sprint 56).
 * Version: 0.1.4 (Sprint 16, the review's F1; 0.1.3, a transaction not confirmed in the wait may still land)
 * Sprint:  05 (SDK and the devnet cycle), lane OPS; 16; 56 (split from ./rpc.ts)
 *
 * Transactions go out with `skipPreflight`, so a refusal lands as a failed transaction whose error is read
 * from the ledger, the way a keeper sees it. The caller signs; this file never reads a key.
 */
import {
  appendTransactionMessageInstructions,
  blockhash,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";

import {
  customErrorCode,
  decodeTransactionEvents,
  errorName,
  MAX_TRANSACTION_VERSION,
  type DecodedEvent,
  type RpcTransaction,
} from "@brot/sdk/read";

import type { Rpc } from "./rpc";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export type Sent = {
  signature: string;
  ok: boolean;
  slot: bigint;
  /** The program's custom error code and its name, when the failure carries one. */
  code: number | null;
  error: string | null;
  err: unknown;
  logs: string[];
  fee: bigint;
  events: DecodedEvent[];
  computeUnits: bigint;
  /** The signed transaction's size on the wire, against the 1,232-byte limit. */
  wireBytes: number;
};

/** Signs `ixs` with the signers on their metas, paid by `payer`, and waits for the ledger's answer. */
export async function send(rpc: Rpc, payer: TransactionSigner, ixs: Instruction[]): Promise<Sent> {
  const latest = await rpc.call<any>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const lifetime = {
    blockhash: blockhash(latest.value.blockhash),
    lastValidBlockHeight: BigInt(latest.value.lastValidBlockHeight),
  };
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  const tx = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(tx);
  await rpc.call("sendTransaction", [getBase64EncodedWireTransaction(tx), { encoding: "base64", skipPreflight: true }]);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const statuses = await rpc.call<any>("getSignatureStatuses", [[signature], { searchTransactionHistory: true }]);
    const status = statuses.value[0];
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) break;
    await sleep(250);
  }
  const options = {
    encoding: "json",
    commitment: "confirmed",
    maxSupportedTransactionVersion: MAX_TRANSACTION_VERSION,
  };
  let landed = await rpc.call<any>("getTransaction", [signature, options]);
  for (let retry = 0; !landed && retry < 20; retry++) {
    await sleep(250);
    landed = await rpc.call<any>("getTransaction", [signature, options]);
  }
  if (!landed) {
    // Not confirmed within the wait does not mean it never lands: until its blockhash expires it still may. Check
    // this signature (getSignatureStatuses) before any retry, or a retry can do the act twice.
    throw new Error(
      `transaction ${signature} not confirmed within the wait; it may still land: check this signature before any retry`,
    );
  }
  const err = landed.meta.err;
  const code = customErrorCode(err);
  return {
    signature,
    ok: err === null,
    slot: BigInt(landed.slot),
    code,
    error: code === null ? (err === null ? null : JSON.stringify(err)) : (errorName(code) ?? `custom ${code}`),
    err,
    logs: landed.meta.logMessages ?? [],
    fee: BigInt(landed.meta.fee ?? 0),
    events: decodeTransactionEvents(landed as RpcTransaction),
    computeUnits: BigInt(landed.meta.computeUnitsConsumed ?? 0),
    wireBytes: getTransactionEncoder().encode(tx).length,
  };
}

/** Throws with the logs unless `sent` succeeded; returns it for chaining. */
export function expectOk(sent: Sent, label: string): Sent {
  if (!sent.ok) throw new Error(`${label} failed: ${sent.error}\n${sent.logs.join("\n")}`);
  return sent;
}

/** Throws unless `sent` failed with the program error `name`. */
export function expectRefusal(sent: Sent, name: string, label: string): Sent {
  if (sent.ok) throw new Error(`${label}: expected ${name}, but it succeeded`);
  if (sent.error !== name) throw new Error(`${label}: expected ${name}, got ${sent.error}\n${sent.logs.join("\n")}`);
  return sent;
}
