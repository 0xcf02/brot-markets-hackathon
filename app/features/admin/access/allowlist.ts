/**
 * Purpose: the team's wallets, the only ones that may open the admin panel (the MVP's whitelist, Ronaldo 2026-10-19):
 *          NEXT_PUBLIC_ADMIN_WALLETS, base58 addresses separated by commas or spaces, inlined at build time, so the
 *          browser decides by itself whether to show "Admin" and no visitor's wallet is ever sent to a server to ask
 *          (the site's rule: the read API is never told which wallet is connected). The list is public; it opens
 *          nothing. Only a signature by one of these wallets, checked on the server, opens /admin (session.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * next.config.ts refuses a build whose list holds anything that is not an address, so a typo never silently locks a
 * founder out or, worse, reads as an empty list.
 */
import { isAddress } from "@solana/kit";

/** The addresses in `raw`, in order and without repeats; `invalid` holds every entry that is not one. */
export function parseAllowlist(raw: string | undefined): { wallets: readonly string[]; invalid: readonly string[] } {
  const parts = (raw ?? "").split(/[\s,]+/).filter(Boolean);
  const wallets = [...new Set(parts.filter((p) => isAddress(p)))];
  return { wallets, invalid: parts.filter((p) => !isAddress(p)) };
}

/** The build's list. Next inlines NEXT_PUBLIC_* only when written out in full, as here. */
export const ADMIN_WALLETS: readonly string[] = parseAllowlist(process.env.NEXT_PUBLIC_ADMIN_WALLETS).wallets;

/** True when `wallet` is on `list` (the build's by default); an empty or missing wallet never is. */
export const isAdminWallet = (wallet: string | null | undefined, list: readonly string[] = ADMIN_WALLETS): boolean =>
  typeof wallet === "string" && wallet !== "" && list.includes(wallet);
