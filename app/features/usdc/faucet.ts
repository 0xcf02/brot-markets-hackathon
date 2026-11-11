/**
 * Purpose: where a wallet gets test USDC (2026-11-11, USDC on devnet): Circle's faucet, offered beside a USDC entry
 *          only on devnet, the same gate as the wallet menu's "Get devnet SOL" (wallet-state.ts), and only when the
 *          wallet has no USDC account or holds less than the entry. A mainnet build names another cluster, so the
 *          link is never drawn there. Pure.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */

/** Circle's public faucet: it serves its devnet USDC (`4zMMC9…DncDU`) to a Solana address. */
export const USDC_FAUCET_URL = "https://faucet.circle.com/";

/** The faucet's link for this build and wallet, or `null`: devnet only, and only when the entry cannot be paid. */
export function usdcFaucetUrl(a: {
  cluster: string;
  accountRead: boolean;
  /** The wallet's USDC units for this campaign's mint; `null` when it has no such account. */
  units: bigint | null;
  /** The entry typed, in units; `null` while none is. */
  entry: bigint | null;
}): string | null {
  if (a.cluster !== "devnet" || !a.accountRead) return null;
  if (a.units === null) return USDC_FAUCET_URL;
  return a.entry !== null && a.units < a.entry ? USDC_FAUCET_URL : null;
}
