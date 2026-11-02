/**
 * Purpose: /admin/brioche/settings, the partner's notice settings (docs/technical/BRIOCHE.md §2.3): behind the guard,
 *          his own settings read on the server (features/admin/brioche/load.ts), then changed by the client
 *          (features/admin/brioche/notice-settings.tsx); a link back to the inbox.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
import Link from "next/link";
import { ArrowLeft, Settings } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { NOTICES } from "@/features/admin/brioche/copy-notices";
import { loadNoticeSettings } from "@/features/admin/brioche/load";
import { NoticeSettingsView } from "@/features/admin/brioche/notice-settings";
import { BriocheUnavailable } from "@/features/admin/brioche/unavailable";

export default async function Page() {
  await requireAdminSession();
  const read = await loadNoticeSettings();
  return (
    <div className="max-w-3xl space-y-5">
      <header>
        <Link href="/admin/brioche/avisos" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {NOTICES.inbox.title}
        </Link>
        <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
          <Settings className="size-7 text-dim" aria-hidden="true" />
          {NOTICES.settings.title}
        </h1>
        <p className="m-0 text-sm text-muted">{NOTICES.settings.intro}</p>
      </header>
      {read.ok ? (
        <NoticeSettingsView initial={read.data} />
      ) : (
        <BriocheUnavailable message={read.message} status={read.status} />
      )}
    </div>
  );
}
