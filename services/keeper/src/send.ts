/**
 * Purpose: the keeper's transaction path: a message with a fresh blockhash, signed by the keeper, sent without
 *          preflight (the simulation already ran) and `maxRetries: 0`, the same bytes rebroadcast every 2 s until a
 *          confirmed status comes back or the block height passes the blockhash's `lastValidBlockHeight` (TP §3.5,
 *          "Transaction landing"); after that it can never land, and the next cycle builds anew. Nothing is sent
 *          unless the send gate is open: a standby installs one that stays closed while the primary answers.
 *          Since the RPC audit of 2026-11-18: a simulation takes `SIMULATION_LIFETIME` (the SDK's `simulate` replaces
 *          the blockhash, so fetching one was a wasted call), and the process counts what it sent (`sendCount`),
 *          so a step can tell whether the accounts the cycle read at its start may have moved since.
 * Version: 0.3.0 (RPC audit: the simulation's lifetime, the send count; 0.2.0, Sprint 06 DoD: rebroadcast)
 * Sprint:  07 (standby keeper and watchdog): the send guard, checked here so no caller can skip it; RPC audit
 */
import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Blockhash,
  type Instruction,
  type TransactionSigner,
} from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";
import type { ReadyMessage } from "@brot/sdk/tx";

/** `err` is the cluster's error object when the transaction landed and failed; absent otherwise. */
export type Landed = { ok: true; signature: string } | { ok: false; signature: string; error: string; err?: unknown };

/** How often the same bytes are sent again, and the longest the keeper waits on one transaction. */
export type SendTiming = {
  rebroadcastMs: number;
  maxWaitMs: number;
  /** The most times the same bytes are sent: a transaction that does not land costs `3 x maxSends` calls (send, status, block height), not a blockhash's whole life. */
  maxSends?: number;
};
/**
 * Sprint 53's fix round (D27): 12 sends, 36 calls: the 61 to 97 calls an unlanded transaction cost (red team L4) are bounded; the next cycle builds anew.
 * Sprint 54 (Sprint 53's delta red team L7): THE one number of sends of every sender (a campaign's resolution, the Clock duties, the settlement, the
 * pots' duties, the house opener), defined here and nowhere else: `sendsOf` is the only place that reads it, and a caller's `timing` without
 * `maxSends` (the daemons' own, every test's) gets it. Twelve sends last about 24 s at the 2 s rebroadcast, where a blockhash lives about 35 s on devnet and
 * 60 s on mainnet: so "not confirmed within 12 sends" is NOT "dead": the same bytes may still land, and what follows (the next cycle's read of the chain
 * before it builds anew) is what makes that harmless, as the program's own checks refuse the second copy of every step.
 */
export const MAX_SENDS = 12;
export const DEFAULT_TIMING: SendTiming = { rebroadcastMs: 2_000, maxWaitMs: 90_000, maxSends: MAX_SENDS };

export type Lifetime = { blockhash: Blockhash; lastValidBlockHeight: bigint };

/** The sends one transaction gets: the caller's own cap, else `MAX_SENDS`. */
export const sendsOf = (timing: SendTiming): number => timing.maxSends ?? MAX_SENDS;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const plain = (_: string, value: unknown) => (typeof value === "bigint" ? value.toString() : value);
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A message of `instructions`, paid by `payer`, with `lifetime` (no RPC call). */
export function messageWith(payer: TransactionSigner, instructions: Instruction[], lifetime: Lifetime): ReadyMessage {
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  ) as ReadyMessage;
}

/** The cluster's latest blockhash and the last block height it is valid for. */
export async function latestLifetime(rpc: SolanaRpc): Promise<Lifetime> {
  const { value } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight };
}

export async function buildMessage(
  rpc: SolanaRpc,
  payer: TransactionSigner,
  instructions: Instruction[],
): Promise<ReadyMessage> {
  return messageWith(payer, instructions, await latestLifetime(rpc));
}

/** A lifetime for a message that is only simulated: the SDK's `simulate` asks `replaceRecentBlockhash`. */
export const SIMULATION_LIFETIME: Lifetime = {
  blockhash: "11111111111111111111111111111111" as Blockhash,
  lastValidBlockHeight: 0n,
};

/** A message of `instructions` to simulate, never to send (no RPC call). */
export const simulationMessage = (payer: TransactionSigner, instructions: Instruction[]): ReadyMessage =>
  messageWith(payer, instructions, SIMULATION_LIFETIME);

/** Transactions this process sent, landed or not: anything one touched may have moved since it was read. */
let sentCount = 0;
export const sendCount = (): number => sentCount;

/** The gate every send passes through. A standby installs one that closes while the primary is alive. */
let maySend: () => boolean = () => true;

export function setSendGate(gate: () => boolean): void {
  maySend = gate;
}

const lastValidOf = (message: ReadyMessage): bigint | null => {
  const lifetime = message.lifetimeConstraint as { lastValidBlockHeight?: bigint };
  return typeof lifetime.lastValidBlockHeight === "bigint" ? lifetime.lastValidBlockHeight : null;
};

/** The transaction's status: landed (ok or failed), or `null` while unknown. Only `confirmed` or better counts. */
async function statusOf(rpc: SolanaRpc, signature: string): Promise<Landed | null> {
  const { value } = await rpc.getSignatureStatuses([signature as never]).send();
  const status = value[0];
  if (!status) return null;
  if (status.err) return { ok: false, signature, error: JSON.stringify(status.err, plain), err: status.err };
  const done = status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized";
  return done ? { ok: true, signature } : null;
}

/** The block height is past `lastValid`; an RPC error reads as "not yet", so the deadline still bounds the loop. */
async function expired(rpc: SolanaRpc, lastValid: bigint | null): Promise<boolean> {
  if (lastValid === null) return false;
  try {
    return (await rpc.getBlockHeight({ commitment: "confirmed" }).send()) > lastValid;
  } catch {
    return false;
  }
}

export async function signAndSend(
  rpc: SolanaRpc,
  message: ReadyMessage,
  timing: SendTiming = DEFAULT_TIMING,
): Promise<Landed> {
  if (!maySend()) throw new Error("send refused: this keeper is not taking over (the primary answers)");
  sentCount++;
  const tx = await signTransactionMessageWithSigners(message);
  const signature = getSignatureFromTransaction(tx);
  const wire = getBase64EncodedWireTransaction(tx);
  const lastValid = lastValidOf(message);
  const deadline = Date.now() + timing.maxWaitMs;
  const cap = sendsOf(timing);
  let sendError: string | null = null;
  for (let sends = 0; Date.now() < deadline && sends < cap; sends++) {
    try {
      await rpc.sendTransaction(wire, { encoding: "base64", skipPreflight: true, maxRetries: 0n }).send();
    } catch (error) {
      sendError = text(error); // a rebroadcast the node refuses (already processed, rate limit) is not fatal
    }
    await sleep(timing.rebroadcastMs);
    const landed = await statusOf(rpc, signature);
    if (landed) return landed;
    if (await expired(rpc, lastValid)) {
      const last = await statusOf(rpc, signature); // it may have landed in the blockhash's last block
      if (last) return last;
      const why = sendError ? `; last send error: ${sendError}` : "";
      return { ok: false, signature, error: `expired: the block height passed ${lastValid}${why}` };
    }
  }
  const why = sendError ? `; last send error: ${sendError}` : "";
  return { ok: false, signature, error: `not confirmed within ${timing.maxWaitMs} ms or ${cap} sends (it may still land)${why}` };
}
