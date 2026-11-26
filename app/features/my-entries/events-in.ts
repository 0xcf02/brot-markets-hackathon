/**
 * Purpose: the program's events in one landed transaction, as the site reads them: `getTransaction` (JSON, confirmed,
 *          up to the SDK's MAX_TRANSACTION_VERSION, so a v1 transaction reads too) decoded by the SDK under its four
 *          decoder rules (this program's inner instructions signed by its event authority only). `null` when the
 *          transaction cannot be read back, a version newer than this client reads (-32015) included: the caller
 *          keeps it as unread and never guesses (Sprint 16, the review's F1). `transactionIn` also names the campaigns
 *          the transaction moved USDC for (usdc-in-tx.ts), so a closed USDC campaign's row keeps its currency.
 * Version: 0.3.0 (USDC on devnet: the campaigns in USDC; 0.2.0, Sprint 16: every transaction version the cluster serves)
 * Sprint:  12 (site: my entries and campaign states); 16
 */
import { signature as toSignature } from "@solana/kit";
import {
  decodeTransactionEvents,
  MAX_TRANSACTION_VERSION,
  type DecodedEvent,
  type RpcTransaction,
  type SolanaRpc,
} from "@brot/sdk/read";

import { usdcCampaignsIn } from "./usdc-in-tx";

const OPTIONS = {
  encoding: "json",
  maxSupportedTransactionVersion: MAX_TRANSACTION_VERSION,
  commitment: "confirmed",
} as const;

async function read(rpc: SolanaRpc, signature: string): Promise<RpcTransaction | null> {
  try {
    return (await rpc.getTransaction(toSignature(signature), OPTIONS).send()) as unknown as RpcTransaction | null;
  } catch {
    return null;
  }
}

/** The events of the landed transactions one client already read: a landed transaction does not change (Sprint 51). */
const KNOWN = new WeakMap<SolanaRpc, Map<string, DecodedEvent[]>>();
const KNOWN_MAX = 200;

/**
 * A landed transaction's events, `null` when it cannot be read back. A client remembers what it read, so the campaigns'
 * look and the pots' look of the win notification (../victory) read each transaction of the wallet's newest page once.
 */
export async function eventsIn(rpc: SolanaRpc, signature: string): Promise<DecodedEvent[] | null> {
  const known = KNOWN.get(rpc) ?? new Map<string, DecodedEvent[]>();
  KNOWN.set(rpc, known);
  const hit = known.get(signature);
  if (hit) return hit;
  const tx = await read(rpc, signature);
  if (!tx) return null;
  const events = decodeTransactionEvents(tx);
  if (known.size >= KNOWN_MAX) known.delete(known.keys().next().value as string);
  known.set(signature, events);
  return events;
}

/**
 * A transaction's events that `mine` keeps (the wallet's own, by role), and the campaigns among those in USDC; `null`
 * when it cannot be read back. Only the kept events are classified (the review's M-1): another event of the same
 * transaction, from an instruction that ignores extra accounts (`finalize_campaign`), proves nothing about the wallet's.
 * A classification that throws proves nothing either: the row then keeps the SOL it had before.
 */
export async function transactionIn(
  rpc: SolanaRpc,
  signature: string,
  mine: (event: DecodedEvent) => boolean,
): Promise<{ events: DecodedEvent[]; usdc: string[] } | null> {
  const tx = await read(rpc, signature);
  if (!tx) return null;
  const events = decodeTransactionEvents(tx).filter(mine);
  const usdc = await usdcCampaignsIn(tx, events).catch(() => [] as string[]);
  return { events, usdc };
}
