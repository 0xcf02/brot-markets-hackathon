/**
 * Purpose: the frame of the team panel's Bot-Discord tab (/admin/discord and below): behind the guard, the tab's title,
 *          a line on what it is, and its own row of sections (features/admin/discord/sub-nav.tsx). Every page below
 *          checks the session again itself, since a layout does not run again on a client navigation.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import type { ReactNode } from "react";
import { Bot } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { DISCORD } from "@/features/admin/discord/copy";
import { SubNav } from "@/features/admin/discord/sub-nav";

export default async function DiscordLayout({ children }: { children: ReactNode }) {
  await requireAdminSession();
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-discord">
      <header className="space-y-3">
        <div>
          <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
            <Bot className="size-7 text-dim" aria-hidden="true" />
            {DISCORD.title}
          </h1>
          <p className="m-0 text-sm text-muted">{DISCORD.intro}</p>
        </div>
        <SubNav />
      </header>
      {children}
    </div>
  );
}
