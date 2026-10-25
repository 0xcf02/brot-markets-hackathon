/**
 * Purpose: the keeper's start refuses an RPC of another cluster than KEEPER_CLUSTER says (Sprint 31, keeper v5's
 *          mainnet-capable configuration): the RPC's genesis hash must be devnet's or mainnet's for those clusters, and a
 *          `local` cluster must be neither, so a keeper set for devnet never sends on mainnet through a mistyped URL,
 *          nor the other way round, and a local test never reaches a real cluster. The hashes are the clusters' own
 *          (scripts/validator/clusters.ts holds the same). Throws by name; never quotes the URL. The ledger service's
 *          chain price source runs the same check against LEDGER_CLUSTER (the fix round), naming its own variable.
 * Version: 0.0.2 (the fix round: the variable named)
 * Sprint:  31 (keeper v5)
 */
import type { SolanaRpc } from "@brot/sdk/read";

import type { KeeperCluster } from "./config";

export const GENESIS: Readonly<Record<"devnet" | "mainnet", string>> = {
  mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
  devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG",
};

/** The RPC is not the cluster the keeper was set for. */
export class ClusterMismatch extends Error {
  override name = "ClusterMismatch";
}

export async function checkCluster(
  rpc: SolanaRpc,
  cluster: KeeperCluster,
  timeoutMs = 20_000,
  variable = "KEEPER_CLUSTER",
): Promise<string> {
  const genesis = await rpc.getGenesisHash().send({ abortSignal: AbortSignal.timeout(timeoutMs) });
  if (cluster === "local") {
    if (genesis === GENESIS.devnet || genesis === GENESIS.mainnet)
      throw new ClusterMismatch(
        `${variable} is local but the RPC is ${genesis === GENESIS.devnet ? "devnet" : "mainnet"}`,
      );
    return genesis;
  }
  if (genesis !== GENESIS[cluster])
    throw new ClusterMismatch(`${variable} is ${cluster} but the RPC is another cluster`);
  return genesis;
}
