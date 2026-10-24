/**
 * Purpose: who acted in the panel, as the bot's history records it (ADMIN-API.md, "Actor"): the signed-in wallet's
 *          role, or "Team" without one, and the wallet shortened to its first and last four characters, "CTO · 4Evd…aWHn"
 *          (a role, never a name). And how it travels: an HTTP header carries bytes, and fetch refuses "…" (U+2026) in a
 *          header value while Bun's server reads "·" back as two Latin-1 characters (both tried, 2026-10-22), so the
 *          header carries the actor URL-encoded (encodeURIComponent: ASCII only), as ADMIN-API.md asks, and the bot
 *          decodes it before it checks it.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */

/** The contract's actor: at most 60 characters of letters, digits, spaces and `·&./()-…`. */
export const ACTOR = /^[\p{L}\p{N} ·&./()\-…]{1,60}$/u;

export const ACTOR_HEADER = "x-brot-actor";

/** "CTO · 4Evd…aWHn"; "Team · 4Evd…aWHn" for a team wallet without a role (roles.ts keeps a role to 40 characters). */
export const actorOf = (wallet: string, role: string | null): string =>
  `${role ?? "Team"} · ${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

/** The header's value: the actor percent-encoded, so every byte is ASCII. */
export const actorHeader = (actor: string): string => encodeURIComponent(actor);
