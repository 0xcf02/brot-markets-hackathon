/**
 * Purpose: the USDC side of a BD batch (Sprint 31's fix round, decision D, Ronaldo 2026-10-25: the fixed US$1,000 paid
 *          directly in USDC): the addresses it reads (the cluster's mint, the operations wallet's own associated token
 *          account as the source, each BD's associated token account), the mint checked (the classic Token program's,
 *          with 6 decimals), each fixed-pay line sorted (held for a person when the wallet is itself a token account or
 *          when its associated token account's address holds anything but this mint's account owned by that wallet;
 *          otherwise sent, its token account created in the same transaction when missing, whose rent the funding
 *          adds), and the payer's USDC balance, which the per-batch funding gate counts as it counts SOL. Pure over the
 *          accounts plan.ts read; it plans, never signs.
 * Version: 0.1.0 (the fix round, decision D)
 * Sprint:  31 (the payout pipeline)
 */
import type { Account } from "./accounts";
import { ataOf, decodeTokenAccount, mintDecimals, TOKEN_PROGRAM, USDC_DECIMALS } from "./usdc";

/** The source and each wallet's associated token account for `mint`. */
export async function usdcAddresses(payer: string, mint: string, wallets: readonly string[]) {
  const atas = new Map<string, string>();
  for (const w of wallets) atas.set(w, await ataOf(w, mint));
  return { source: await ataOf(payer, mint), atas };
}

/** Why the mint account cannot be the fixed pay's, or null. */
export function mintRefusal(account: Account): string | null {
  if (account === null) return "the cluster's USDC mint does not exist on this RPC";
  const decimals = mintDecimals(account.owner, account.data);
  if (decimals === null) return "the cluster's USDC mint is not a mint of the Token program";
  return decimals === USDC_DECIMALS ? null : `the USDC mint has ${decimals} decimals, not ${USDC_DECIMALS}`;
}

export type UsdcSort = { tokenAccount: string } & ({ createAta: boolean } | { held: string });

/** Where a fixed-pay line goes: sent (creating its token account when missing), or held for a person with why. */
export function sortUsdcLine(
  wallet: string,
  walletAccount: Account,
  ata: string,
  ataAccount: Account,
  mint: string,
): UsdcSort {
  if (walletAccount?.owner === TOKEN_PROGRAM)
    return { tokenAccount: ata, held: "a token account, not a wallet: the fixed pay goes to a wallet's own account" };
  if (ataAccount === null) return { tokenAccount: ata, createAta: true };
  const t = decodeTokenAccount(ataAccount.owner, ataAccount.data);
  if (t === null || t.mint !== mint || t.owner !== wallet)
    return { tokenAccount: ata, held: "its associated token account's address holds another account" };
  return { tokenAccount: ata, createAta: false };
}

/** The payer's USDC in its own associated token account; 0 when that account is missing (the funding creates it). */
export function usdcBalanceOf(source: Account, payer: string, mint: string): bigint | null {
  if (source === null) return 0n;
  const t = decodeTokenAccount(source.owner, source.data);
  return t !== null && t.mint === mint && t.owner === payer ? t.amount : null;
}
