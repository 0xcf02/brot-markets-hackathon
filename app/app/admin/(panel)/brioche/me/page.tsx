/**
 * Purpose: /admin/brioche/me, "My cards" (docs/technical/BRIOCHE.md §1.1, Q4): behind the guard, the cards and the
 *          checklist items in the partner's name across every board, read on the server (load.ts) and grouped by the
 *          client (features/admin/brioche/my-cards.tsx), or the mascot and what to check when they cannot be read.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
import Link from "next/link";
import { ArrowLeft, CheckSquare } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { BRIOCHE } from "@/features/admin/brioche/copy";
import { VIEWS_COPY } from "@/features/admin/brioche/copy-views";
import { loadMine } from "@/features/admin/brioche/load";
import { MyCards } from "@/features/admin/brioche/my-cards";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadMine();
  return (
    <div className="space-y-5">
      <header>
        <Link href="/admin/brioche" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {BRIOCHE.title}
        </Link>
        <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
          <CheckSquare className="size-7 text-dim" aria-hidden="true" />
          {VIEWS_COPY.mine.title}
        </h1>
        <p className="m-0 text-sm text-muted">{VIEWS_COPY.mine.intro}</p>
      </header>
      {read.ok ? (
        <MyCards mine={read.data.mine} members={read.data.members} />
      ) : (
        <BriocheUnavailable message={read.message} status={read.status} />
      )}
    </div>
  );
}
