/**
 * Purpose: the frame of the Vitrine tab (/admin/vitrine and below): behind the guard, the tab's title, its line and its
 *          own row of sections, Outreach and Build log (features/admin/vitrine/sub-nav.tsx). Every page below checks the
 *          session again itself, since a layout does not run again on a client navigation.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import type { ReactNode } from "react";
import { Store } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { VITRINE } from "@/features/admin/vitrine/copy";
import { VitrineNav } from "@/features/admin/vitrine/sub-nav";

export default async function VitrineLayout({ children }: { children: ReactNode }) {
  await requireAdminSession();
  return (
    <div className="min-w-0 space-y-5">
      <header className="space-y-3">
        <div>
          <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
            <Store className="size-7 text-dim" aria-hidden="true" />
            {VITRINE.title}
          </h1>
          <p className="m-0 text-sm text-muted">{VITRINE.intro}</p>
        </div>
        <VitrineNav />
      </header>
      {children}
    </div>
  );
}
