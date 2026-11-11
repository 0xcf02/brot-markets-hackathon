/**
 * Purpose: the site's Connection, named for the wallet by the site's cluster. The wallet adapter picks the chain of every
 *          send from `connection.rpcEndpoint` (`getChainForEndpoint`: "devnet" in the URL is devnet, any URL it does
 *          not know is mainnet), and refuses before the wallet opens when the account does not hold that chain. v5's RPC
 *          is its own relay (`https://v5.brot.markets/rpc`), which names no cluster: every send asked for mainnet, and
 *          the Mobile Wallet Adapter, authorised for devnet only, failed every entry, opening and claim in the Android
 *          app with "Your wallet gave no answer" (2026-11-06). Requests still go to the site's RPC; only the name the
 *          adapter reads is the cluster's public endpoint. An unknown cluster keeps the RPC URL as its name.
 * Version: 0.1.0
 * Sprint:  the Android app on v5 (2026-11-06)
 */
import { Connection, type ConnectionConfig } from "@solana/web3.js";

const PUBLIC_ENDPOINTS: Record<string, string> = {
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  local: "http://localhost:8899",
};

/** The public endpoint that names a cluster to the wallet adapter, or null for a cluster it cannot name. */
export const clusterEndpoint = (cluster: string): string | null => PUBLIC_ENDPOINTS[cluster] ?? null;

export class ClusterConnection extends Connection {
  readonly #name: string;

  constructor(endpoint: string, cluster: string, config?: ConnectionConfig) {
    super(endpoint, config);
    this.#name = clusterEndpoint(cluster) ?? endpoint;
  }

  /** What the wallet adapter reads to choose the chain; web3.js itself never reads it (it sends to the URL given). */
  override get rpcEndpoint(): string {
    return this.#name;
  }
}
