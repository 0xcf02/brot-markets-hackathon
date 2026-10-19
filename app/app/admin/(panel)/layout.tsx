/**
 * Purpose: the frame of every team page under /admin (the route group leaves the URL alone and keeps /admin/sign-in
 *          outside it): the AdminGuard runs first (features/admin/access/guard.ts; a visitor without a team session is
 *          sent to the sign-in page), then the panel's shell with the signed-in wallet and its role. Every page below
 *          checks the session again itself, since a layout does not run again on a client navigation. Out of search
 *          engines.
 * Version: 0.1.1
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { requireAdminSession, roleOf } from "@/features/admin/access/guard";
import { AdminShell } from "@/features/admin/shell/admin-shell";

export const metadata: Metadata = { title: "Team panel · Brot Markets", robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await requireAdminSession();
  return (
    <AdminShell session={session} role={roleOf(session.wallet)}>
      {children}
    </AdminShell>
  );
}
