/**
 * Purpose: the cluster an indexer file or a statement is bound to (Sprint 32's review): the RPC's genesis hash, or, for
 *          a Surfpool fork, `fork:<genesis>`, since a fork answers the genesis hash of the cluster it copies; a fork is
 *          told by the `surfnet-version` its `getVersion` carries (scripts/deploy/mainnet-cluster.ts reads it the same
 *          way). The indexer stamps its file with it at its start and at a rebuild (db/store.ts), the referral routine
 *          and the ledger's `prepare` compare their RPC's with the file's or the statement's, and the ledger accepts a
 *          fork's only as a local cluster. Reads two RPC methods; holds no key.
 * Version: 0.1.0
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { SolanaRpc } from "@brot/sdk/read";

/** The prefix a Surfpool fork's stamp carries before the genesis hash it answers. */
export const FORK = "fork:";

/** The RPC's cluster stamp: its genesis hash, or `fork:<genesis>` when the node is a Surfpool fork. */
export async function clusterStampOf(rpc: SolanaRpc, timeoutMs = 20_000): Promise<string> {
  const genesis = await rpc.getGenesisHash().send({ abortSignal: AbortSignal.timeout(timeoutMs) });
  const version = (await rpc.getVersion().send({ abortSignal: AbortSignal.timeout(timeoutMs) })) as unknown;
  const surfnet = (version as Record<string, unknown> | null)?.["surfnet-version"];
  return typeof surfnet === "string" ? `${FORK}${genesis}` : genesis;
}
