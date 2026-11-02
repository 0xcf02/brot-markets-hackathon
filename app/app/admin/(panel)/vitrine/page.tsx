/**
 * Purpose: /admin/vitrine, the outreach dashboard: behind the guard, the tab's title and line, and the overview read on
 *          the server from brot-vitrine (features/admin/vitrine), or what to check when it cannot be read.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Store } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { VITRINE } from "@/features/admin/vitrine/copy";
import { loadOverview } from "@/features/admin/vitrine/load";
import { VitrineUnavailable } from "@/features/admin/vitrine/unavailable";
import { VitrineHome } from "@/features/admin/vitrine/vitrine-home";

export default async function Page() {
  await requireAdminSession();
  const read = await loadOverview();
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-vitrine">
      <header>
        <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
          <Store className="size-7 text-dim" aria-hidden="true" />
          {VITRINE.title}
        </h1>
        <p className="m-0 text-sm text-muted">{VITRINE.intro}</p>
      </header>
      {read.ok ? <VitrineHome overview={read.data} /> : <VitrineUnavailable failure={read} />}
    </div>
  );
}
