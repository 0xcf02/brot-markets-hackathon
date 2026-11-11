/**
 * Purpose: where a wallet gets test USDC (2026-11-11, USDC on devnet): Circle's faucet, offered beside a USDC entry
 *          only in a build that names devnet itself (`NEXT_PUBLIC_CLUSTER=devnet`: no default stands in for it, so a
 *          build that forgets the variable shows nothing; the review's L-2), only on a campaign in Circle's devnet
 *          USDC (the faucet serves no other token, and the local stack's test mint is another), and only when the
 *          wallet has no USDC account or holds less than its entry and its Turbo. Pure.
 * Version: 0.2.0 (the review's L-2: the explicit cluster, the mint, the Turbo; 0.1.0)
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */

/** Circle's public faucet: it serves its devnet USDC to a Solana address. */
export const USDC_FAUCET_URL = "https://faucet.circle.com/";
/** Circle's devnet USDC, the only mint its faucet serves on Solana's devnet. */
export const USDC_DEVNET_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

/** The faucet's link for this build and wallet, or `null`: devnet only, and only when the entry cannot be paid. */
export function usdcFaucetUrl(a: {
  /** `process.env.NEXT_PUBLIC_CLUSTER` as built, never a default. */
  cluster: string | undefined;
  /** The campaign's mint, read from its token vault; `null` while unread. */
  mint: string | null;
  accountRead: boolean;
  /** The wallet's USDC units for this campaign's mint; `null` when it has no such account. */
  units: bigint | null;
  /** The entry typed and its Turbo, in units; `null` while none is typed. */
  entry: bigint | null;
}): string | null {
  if (a.cluster !== "devnet" || a.mint !== USDC_DEVNET_MINT || !a.accountRead) return null;
  if (a.units === null) return USDC_FAUCET_URL;
  return a.entry !== null && a.units < a.entry ? USDC_FAUCET_URL : null;
}
