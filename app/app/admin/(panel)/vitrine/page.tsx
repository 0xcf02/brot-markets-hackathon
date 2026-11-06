/**
 * Purpose: /admin/vitrine, the outreach dashboard: behind the guard, the overview read on the server from brot-vitrine
 *          (features/admin/vitrine), or what to check when it cannot be read. The tab's title, line and sections are in
 *          the layout beside this page (since 2026-11-06, when the Build log joined Vitrine).
 * Version: 0.1.1 (the title moved to the layout; 0.1.0, Vitrine)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { loadOverview } from "@/features/admin/vitrine/load";
import { VitrineUnavailable } from "@/features/admin/vitrine/unavailable";
import { VitrineHome } from "@/features/admin/vitrine/vitrine-home";

export default async function Page() {
  await requireAdminSession();
  const read = await loadOverview();
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-vitrine">
      {read.ok ? <VitrineHome overview={read.data} /> : <VitrineUnavailable failure={read} />}
    </div>
  );
}
