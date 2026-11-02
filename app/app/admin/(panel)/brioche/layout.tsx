/**
 * Purpose: the frame of the team panel's Brioche tab (/admin/brioche and below): behind the guard, and wide enough for
 *          a board's columns. Every page below checks the session again itself, since a layout does not run again on a
 *          client navigation.
 * Version: 0.1.0
 * Sprint:  Brioche Q1 (docs/technical/BRIOCHE.md), 2026-11-01
 */
import type { ReactNode } from "react";

import { requireAdminSession } from "@/features/admin/access/guard";

export default async function BriocheLayout({ children }: { children: ReactNode }) {
  await requireAdminSession();
  return (
    <div className="min-w-0" data-testid="admin-brioche">
      {children}
    </div>
  );
}
