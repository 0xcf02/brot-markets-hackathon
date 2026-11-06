/**
 * Purpose: /admin/vitrine/build-log, the weekly public card for #buildinpublic, inside the Vitrine tab (its title and
 *          sections are in the layout): behind the guard, one line on what it is, and the form with the card
 *          (features/admin/build-log), opened on this week with the chain's figures.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BuildLogHome } from "@/features/admin/build-log/build-log-home";
import { BUILD_LOG } from "@/features/admin/build-log/copy";
import { loadBuildLog } from "@/features/admin/build-log/load";

export default async function Page() {
  await requireAdminSession();
  const page = await loadBuildLog();
  return (
    <div className="min-w-0 space-y-4" data-testid="admin-build-log">
      <p className="m-0 text-sm text-muted">{BUILD_LOG.intro}</p>
      <BuildLogHome
        weeks={page.weeks}
        draft={page.draft}
        hasChain={page.chain !== null}
        storeProblem={page.storeProblem}
      />
    </div>
  );
}
