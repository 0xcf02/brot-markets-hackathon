/**
 * Purpose: the frame of the team panel's Pretzel tab (/admin/pretzel and below), the AI hub: behind the guard, the
 *          tab's title, a line on what it is, and its row of sections. Every page below checks the session again itself.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";

import { requireAdminSession } from "@/features/admin/access/guard";
import { PRETZEL } from "@/features/admin/pretzel/copy";
import { PretzelNav } from "@/features/admin/pretzel/sub-nav";

export default async function PretzelLayout({ children }: { children: ReactNode }) {
  await requireAdminSession();
  return (
    <div className="min-w-0 space-y-5" data-testid="admin-pretzel">
      <header className="space-y-3">
        <div>
          <h1 className="m-0 flex items-center gap-2 font-display text-4xl font-bold">
            <Sparkles className="size-7 text-dim" aria-hidden="true" />
            {PRETZEL.title}
          </h1>
          <p className="m-0 text-sm text-muted">{PRETZEL.intro}</p>
        </div>
        <PretzelNav />
      </header>
      {children}
    </div>
  );
}
