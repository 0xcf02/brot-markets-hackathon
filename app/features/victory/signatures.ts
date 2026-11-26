/**
 * Purpose: the wallet's newest signatures, listed ONCE per look (Sprint 51's fix round, privacy L5: the campaigns' look and the pots'
 *          look both read the same page of `getSignaturesForAddress`, so the RPC service is asked for it once, not twice). A look
 *          builds one `SignaturesOnce` and hands it to both; the wallet is in the request body only, never in a URL.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { address } from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";

/** How many of the wallet's newest transactions a look reads. */
export const SIGNATURES_PAGE = 20;

export type Listed = readonly { readonly signature: string; readonly err: unknown }[];
/** The wallet's signatures of this look: the first call lists them, every later call returns the same answer. */
export type SignaturesOnce = () => Promise<Listed>;

/** One page of the wallet's newest signatures, as the campaigns' look has always read it. */
export const listSignatures = (rpc: SolanaRpc, wallet: string): Promise<Listed> =>
  rpc.getSignaturesForAddress(address(wallet), { limit: SIGNATURES_PAGE, commitment: "confirmed" }).send();

/** A look's own one-time listing. */
export function signaturesOnce(rpc: SolanaRpc, wallet: string): SignaturesOnce {
  let held: Promise<Listed> | null = null;
  return () => (held ??= listSignatures(rpc, wallet));
}
