/**
 * Purpose: /admin/brioche/avisos, the partner's inbox (docs/technical/BRIOCHE.md §2.2): behind the guard, its first
 *          50 notices, the team and the kinds read on the server (features/admin/brioche/load.ts), then the inbox
 *          drawn by the client (features/admin/brioche/inbox.tsx), with a link to the notice settings.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
import Link from "next/link";
import { Bell, Settings } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { NOTICES } from "@/features/admin/brioche/copy-notices";
import { Inbox } from "@/features/admin/brioche/inbox";
import { loadInbox } from "@/features/admin/brioche/load";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadInbox();
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
            <Bell className="size-7 text-dim" aria-hidden="true" />
            {NOTICES.inbox.title}
          </h1>
          <p className="m-0 text-sm text-muted">{NOTICES.inbox.intro}</p>
        </div>
        <Link
          href="/admin/brioche/settings"
          className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted hover:text-text"
        >
          <Settings className="size-4" aria-hidden="true" />
          {NOTICES.inbox.settings}
        </Link>
      </header>
      {read.ok ? (
        <Inbox initial={read.data.page} members={read.data.members} kinds={read.data.kinds} />
      ) : (
        <BriocheUnavailable message={read.message} status={read.status} />
      )}
    </div>
  );
}
