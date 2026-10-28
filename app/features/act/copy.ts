/**
 * Purpose: the words of a site act's sheet (Sprint 34; D-m vocabulary; English per L-01): preparing, what the wallet
 *          will sign as the summary reads it, the program's answer to the simulation, the hand-off to the wallet, what
 *          was sent, and why nothing was. Shared by the cancel of a campaign, an opening with a credit and an entry
 *          paid with a voucher.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { formatSol } from "@brot/sdk/read";

const sol = (lamports: bigint) => formatSol(lamports).replace(/\.?0+$/, "");

export const ACT = {
  preparing: "Checking it against the chain…",
  signing: "Waiting for the wallet…",
  summary: "What your wallet will sign, read from the transaction itself:",
  atMost: (lamports: bigint) => `At most ${sol(lamports)} SOL leaves your wallet for it, the network fee included.`,
  accepted: "The program accepts it as the chain stands now.",
  refused: (why: string) => `The program would refuse it: ${why}`,
  untrusted: "The summary cannot read this transaction: nothing is signed.",
  sign: "Sign with the wallet",
  again: "Check again",
  close: "Close",
  sent: (signature: string) => `Sent by your wallet. Transaction ${signature.slice(0, 8)}…; the campaign updates once it lands.`,
  failed: (why: string) => `Nothing was sent: ${why}`,
  noWallet: "Connect a wallet first: the campaign's own wallet signs this.",
  noDeploy: "This build of the site does not know the program's deploy, so it never asks a wallet to sign.",
  upgraded: "The program was upgraded after this page was built. Reload the page before signing anything.",
} as const;
