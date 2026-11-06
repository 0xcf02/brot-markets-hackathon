/**
 * Purpose: /admin/build-log, the weekly public card for #buildinpublic: behind the guard, the tab's title and line, and
 *          the form with the card (features/admin/build-log), opened on this week with the chain's figures.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { Rocket } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { BuildLogHome } from "@/features/admin/build-log/build-log-home";
import { BUILD_LOG } from "@/features/admin/build-log/copy";
import { loadBuildLog } from "@/features/admin/build-log/load";

export default async function Page() {
  await requireAdminSession();
  const page = await loadBuildLog();
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-build-log">
      <header>
        <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
          <Rocket className="size-7 text-dim" aria-hidden="true" />
          {BUILD_LOG.title}
        </h1>
        <p className="m-0 text-sm text-muted">{BUILD_LOG.intro}</p>
      </header>
      <BuildLogHome
        weeks={page.weeks}
        draft={page.draft}
        hasChain={page.chain !== null}
        storeProblem={page.storeProblem}
      />
    </div>
  );
}
