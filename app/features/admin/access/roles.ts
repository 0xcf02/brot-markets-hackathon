/**
 * Purpose: each team wallet's role, the word the panel shows beside the signed-in wallet: a role such as "COO", never
 *          a person's name (Ronaldo, 2026-10-19). ADMIN_WALLET_ROLES holds "address=Role" pairs separated by commas and
 *          is read by the server only, never as NEXT_PUBLIC_*: the public bundle carries the addresses (allowlist.ts)
 *          and nothing about whose they are, and a role reaches only a signed-in team member. A wallet without a role
 *          shows its address alone.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { isAddress } from "@solana/kit";

export const ROLE_MAX = 40;
/** Letters, digits, spaces and a few separators ("COO & CLO", "Head Baker · CEO"). */
const ROLE = /^[\p{L}\p{N} &·./()-]+$/u;

/** The roles by wallet, or the position (from 1) of the first entry that is not a valid "address=Role". */
export function parseRoles(raw: string | undefined): ReadonlyMap<string, string> | { bad: number } {
  const roles = new Map<string, string>();
  const pairs = (raw ?? "")
    .split(",")
    .map((pair) => pair.trim())
    .filter(Boolean);
  for (const [i, pair] of pairs.entries()) {
    const at = pair.indexOf("=");
    const wallet = pair.slice(0, at).trim();
    const role = pair.slice(at + 1).trim();
    const valid = at > 0 && isAddress(wallet) && !roles.has(wallet) && role.length <= ROLE_MAX && ROLE.test(role);
    if (!valid) return { bad: i + 1 };
    roles.set(wallet, role);
  }
  return roles;
}
