/**
 * Purpose: the cluster an indexer file or a statement is bound to (Sprint 32's review): the RPC's genesis hash, or, for
 *          a Surfpool fork, `fork:<genesis>`, since a fork answers the genesis hash of the cluster it copies; a fork is
 *          told by the `surfnet-version` its `getVersion` carries (scripts/deploy/mainnet-cluster.ts reads it the same
 *          way). The indexer stamps its file with it at its start and at a rebuild (db/store.ts), the referral routine
 *          and the ledger's `prepare` compare their RPC's with the file's or the statement's, and the ledger accepts a
 *          fork's only as a local cluster. Reads two RPC methods; holds no key.
 * Version: 0.2.0 (Sprint 57: the start check against INDEXER_CLUSTER; 0.1.0)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 57
 */
import { clusterFromName, type SolanaRpc } from "@brot/sdk/read";

import { ClusterMismatch, GENESIS } from "../../keeper/src/cluster-check";

/** The prefix a Surfpool fork's stamp carries before the genesis hash it answers. */
export const FORK = "fork:";

/** The RPC's cluster stamp: its genesis hash, or `fork:<genesis>` when the node is a Surfpool fork. */
export async function clusterStampOf(rpc: SolanaRpc, timeoutMs = 20_000): Promise<string> {
  const genesis = await rpc.getGenesisHash().send({ abortSignal: AbortSignal.timeout(timeoutMs) });
  const version = (await rpc.getVersion().send({ abortSignal: AbortSignal.timeout(timeoutMs) })) as unknown;
  const surfnet = (version as Record<string, unknown> | null)?.["surfnet-version"];
  return typeof surfnet === "string" ? `${FORK}${genesis}` : genesis;
}

/**
 * Sprint 57 (A4's early sign, red team M1): the RPC must be the cluster `INDEXER_CLUSTER` names, checked at the start with the
 * stamp already read (so a fork is told apart), by the keeper's own genesis table and error (keeper/src/cluster-check.ts, which
 * the ledger runs too). `devnet` (also when unset: the default every indexer had) and `mainnet`/`mainnet-beta` need the cluster's
 * own genesis hash, never a fork's; `local` needs neither, so a local validator or a Surfpool fork is welcome and a real cluster
 * is not. Throws by name; never quotes the URL. A name `clusterFromName` does not know throws as it does at the config.
 */
export function checkClusterStamp(stamp: string, raw: string | undefined, variable = "INDEXER_CLUSTER"): void {
  const name = raw?.trim();
  if (name === "local") {
    if (stamp === GENESIS.devnet || stamp === GENESIS.mainnet)
      throw new ClusterMismatch(`${variable} is local but the RPC is ${stamp === GENESIS.devnet ? "devnet" : "mainnet"}`);
    return;
  }
  const cluster = clusterFromName(name);
  if (stamp !== GENESIS[cluster]) throw new ClusterMismatch(`${variable} is ${cluster} but the RPC is another cluster`);
}
