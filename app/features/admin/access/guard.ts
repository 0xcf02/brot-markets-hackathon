/**
 * Purpose: the AdminGuard, the panel's data access check (Next's "data access layer"), on the server only: the
 *          session the request's cookie opens, once per render, and `requireAdminSession`, which every /admin page and
 *          loader calls before it reads anything, sending everyone else to the sign-in page. proxy.ts redirects the
 *          same requests earlier, as an optimistic check; this is the one that counts, since a layout does not run
 *          again on a client navigation and a matcher can drift. And the signed-in wallet's role, for the shell.
 * Version: 0.1.1
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { cookieNames, readSession, type AdminSession } from "./session";
import { adminSettings, nowSeconds } from "./settings";

export const getAdminSession = cache(async (): Promise<AdminSession | null> => {
  // The request's cookies first, always: that makes every page that calls the guard render per request. Read after an
  // early return, a build without the settings would prerender the panel as static pages with the guard's answer baked in.
  const jar = await cookies();
  const settings = adminSettings();
  if (!settings) return null;
  return readSession(jar.get(cookieNames(settings).session)?.value, settings, nowSeconds());
});

/** The signed-in team wallet, or a redirect to the sign-in page (the base path is added by Next). */
export async function requireAdminSession(): Promise<AdminSession> {
  const session = await getAdminSession();
  if (!session) redirect("/admin/sign-in");
  return session;
}

/** The team wallet's role (ADMIN_WALLET_ROLES), never a name; null when it has none. Only for a signed-in wallet. */
export const roleOf = (wallet: string): string | null => adminSettings()?.roles.get(wallet) ?? null;
