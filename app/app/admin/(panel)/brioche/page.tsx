/**
 * Purpose: /admin/brioche, the Brioche tab's first page: behind the guard, the tab's title and line, and the boards
 *          read on the server (features/admin/brioche/load.ts), or the mascot and what to check when they cannot be read.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import { SquareKanban } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { BriocheHome } from "@/features/admin/brioche/brioche-home";
import { BRIOCHE } from "@/features/admin/brioche/copy";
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
      </header>
      {read.ok ? (
        <BriocheHome initial={read.data.boards} />
      ) : (
        <BriocheUnavailable message={read.message} status={read.status} />
      )}
    </div>
  );
}
