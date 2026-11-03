/**
 * Purpose: /admin/brioche, the Brioche tab's first page: behind the guard, the tab's title and line, and the boards
 *          read on the server (features/admin/brioche/load.ts), or the mascot and what to check when they cannot be read.
 *          From Q3, links to the notices and their settings; from Q4, to "My cards".
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q3, 2026-11-02; Q4, 2026-11-02
 */
import Link from "next/link";
import { Bell, CheckSquare, Settings, SquareKanban } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { BriocheHome } from "@/features/admin/brioche/brioche-home";
import { BRIOCHE } from "@/features/admin/brioche/copy";
import { NOTICES } from "@/features/admin/brioche/copy-notices";
import { VIEWS_COPY } from "@/features/admin/brioche/copy-views";
import { loadBoards } from "@/features/admin/brioche/load";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadBoards();
  return (
    <div className="space-y-5">
      <header>
        <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
          <SquareKanban className="size-7 text-dim" aria-hidden="true" />
          {BRIOCHE.title}
        </h1>
        <p className="m-0 text-sm text-muted">{BRIOCHE.intro}</p>
        <nav aria-label={BRIOCHE.title} className="mt-2 flex flex-wrap gap-4 text-sm">
          <Link href="/admin/brioche/me" className="inline-flex items-center gap-1.5 text-muted hover:text-text">
            <CheckSquare className="size-4" aria-hidden="true" />
            {VIEWS_COPY.mine.title}
          </Link>
          <Link href="/admin/brioche/avisos" className="inline-flex items-center gap-1.5 text-muted hover:text-text">
            <Bell className="size-4" aria-hidden="true" />
            {NOTICES.links.inbox}
          </Link>
          <Link href="/admin/brioche/settings" className="inline-flex items-center gap-1.5 text-muted hover:text-text">
            <Settings className="size-4" aria-hidden="true" />
            {NOTICES.links.settings}
          </Link>
        </nav>
      </header>
      {read.ok ? (
        <BriocheHome initial={read.data.boards} />
      ) : (
        <BriocheUnavailable message={read.message} status={read.status} />
      )}
    </div>
  );
}
