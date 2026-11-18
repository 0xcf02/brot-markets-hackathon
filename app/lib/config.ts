import { clusterFromName } from "@brot/sdk/read";

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? "https://api.devnet.solana.com";

/**
 * The privacy page every footer links (the founder's answer 9a, 2026-10-10): today the landing's, with the waitlist's
 * leave form. A plain link to another origin; when this site takes the landing's address, the page moves here.
 */
export const PRIVACY_URL = "https://brot.markets/privacy";

/**
 * The cluster's name, for explorer links (`devnet` or `mainnet-beta`, as the site's builds write it); missing, devnet,
 * today's default. Sprint 44: the SDK's one mapper (`clusterFromName`) reads it as the build the site talks to,
 * `SITE_CLUSTER`, and refuses any other name, so a mistyped build stops here instead of offering another cluster's kinds.
 */
export const CLUSTER = process.env.NEXT_PUBLIC_CLUSTER || "devnet";
export const SITE_CLUSTER = clusterFromName(CLUSTER);

const explorer = (path: string) =>
  `https://explorer.solana.com/${path}${CLUSTER === "mainnet-beta" ? "" : `?cluster=${CLUSTER}`}`;
export const explorerAddress = (address: string) => explorer(`address/${address}`);
export const explorerTx = (signature: string) => explorer(`tx/${signature}`);
/** Solscan, where the campaign page links the transaction that opened the campaign (Ronaldo, 2026-10-11). */
export const solscanTx = (signature: string) =>
  `https://solscan.io/tx/${signature}${CLUSTER === "mainnet-beta" ? "" : `?cluster=${CLUSTER}`}`;
