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

export async function eventsIn(rpc: SolanaRpc, signature: string): Promise<DecodedEvent[] | null> {
  const tx = await read(rpc, signature);
  return tx ? decodeTransactionEvents(tx) : null;
}

/** A transaction's events and the campaigns among them in USDC; `null` when it cannot be read back. */
export async function transactionIn(
  rpc: SolanaRpc,
  signature: string,
): Promise<{ events: DecodedEvent[]; usdc: string[] } | null> {
  const tx = await read(rpc, signature);
  if (!tx) return null;
  const events = decodeTransactionEvents(tx);
  return { events, usdc: await usdcCampaignsIn(tx, events) };
}
