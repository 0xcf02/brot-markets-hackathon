/**
 * Purpose: the words of a site act's sheet (Sprint 34; D-m vocabulary; English per L-01): preparing, what the wallet
 *          will sign as the summary reads it, the most it can take (the rents of what it creates said apart), the
 *          program's answer to the simulation, the hand-off to the wallet, what was sent, why nothing was, and the
 *          wallet's error that may hide a sent transaction. Shared by the cancel of a campaign, an opening with a
 *          credit, an added prize and an entry paid with a voucher.
 * Version: 0.2.0 (the review round: the rents, "may have been sent", prepared again; 0.1.0, built)
 * Sprint:  34 (the site for v5)
 */
import { formatSol } from "@brot/sdk/read";

const sol = (lamports: bigint) => formatSol(lamports).replace(/\.?0+$/, "");

export const ACT = {
  preparing: "Checking it against the chain…",
  signing: "Waiting for the wallet…",
  summary: "What your wallet will sign, read from the transaction itself:",
  atMost: (lamports: bigint, rents: bigint) =>
    rents > 0n
      ? `At most ${sol(lamports)} SOL leaves your wallet for it: the network fee and ${sol(rents)} SOL of account rents included, the rents returned when those accounts close.`
      : `At most ${sol(lamports)} SOL leaves your wallet for it, the network fee included.`,
  /** A USDC act (a USDC prize, 2026-11-11): its units first; the SOL line below says the rents and the fee. */
  atMostUsdc: (units: string) => `At most ${units} USDC leaves your USDC account for it, plus the SOL below.`,
  accepted: "The program accepts it as the chain stands now.",
  refused: (why: string) => `The program would refuse it: ${why}`,
  untrusted: "The summary cannot read this transaction: nothing is signed.",
  sign: "Sign with the wallet",
  again: "Check again",
  close: "Close",
  refreshed: "Prepared again: the network moved on while this was open. Check it again before you sign.",
  sent: (signature: string) => `Sent by your wallet. Transaction ${signature.slice(0, 8)}…; the campaign updates once it lands.`,
  failed: (why: string) => `Nothing was sent: ${why}`,
  maybeSent: (why: string) =>
    `Your wallet did not confirm it, so it may have been sent (${why}). The page reads the chain again: check it before you try again.`,
  noWallet: "Connect a wallet first: the campaign's own wallet signs this.",
  noDeploy: "This build of the site does not know the program's deploy, so it never asks a wallet to sign.",
  upgraded: "The program was upgraded after this page was built. Reload the page before signing anything.",
} as const;
