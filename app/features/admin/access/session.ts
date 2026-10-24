/**
 * Purpose: the admin panel's cookies, on the server only: their names (with the `__Secure-` prefix over https), their
 *          options (HttpOnly, Secure over https, scoped to `${basePath}/admin`, so the landing and the rest of the site
 *          never receive them; the session SameSite=Lax so a link into /admin works, the challenge Strict), the check
 *          that a request comes from the site's own origin (every POST and DELETE), and the session a cookie opens:
 *          sealed by this server, current, and for a wallet still on the build's list, so removing a wallet from
 *          NEXT_PUBLIC_ADMIN_WALLETS and building again ends its sessions.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { ADMIN_WALLETS, isAdminWallet } from "./allowlist";
import type { AdminSettings } from "./settings";
import { open } from "./token";

export type AdminSession = { wallet: string; expiresAt: number };

export const cookieNames = (s: Pick<AdminSettings, "secure">) => ({
  session: s.secure ? "__Secure-brot-admin" : "brot-admin",
  challenge: s.secure ? "__Secure-brot-admin-challenge" : "brot-admin-challenge",
});

export const cookieOptions = (s: AdminSettings, kind: "session" | "challenge", maxAge: number) => ({
  httpOnly: true,
  secure: s.secure,
  sameSite: kind === "session" ? ("lax" as const) : ("strict" as const),
  path: `${s.basePath}/admin`,
  maxAge,
});

/** A state-changing request must come from the site's own pages: its Origin is ADMIN_ORIGIN. */
export const fromOwnOrigin = (request: Request, s: AdminSettings): boolean =>
  request.headers.get("origin") === s.origin;

/** The session in a cookie's value at `now`, or null. */
export function readSession(
  value: string | undefined,
  s: AdminSettings,
  now: number,
  list: readonly string[] = ADMIN_WALLETS,
): AdminSession | null {
  const sealed = open(value, "session", s.secret, now);
  if (!sealed || !isAdminWallet(sealed.w, list)) return null;
  return { wallet: sealed.w, expiresAt: sealed.exp };
}
