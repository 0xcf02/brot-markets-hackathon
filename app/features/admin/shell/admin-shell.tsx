/**
 * Purpose: the admin panel's frame, inside the site's own top bar and footer: the sidebar (sections.ts) on the left
 *          from 900 px and a row of tabs above the page below it, and over the page the signed-in team wallet with its
 *          role (never a name), until when its session lasts, Brioche's notice bell (brioche/bell.tsx, from Q3) and
 *          "Sign out". It draws what the guard already checked; it checks nothing itself.
 * Version: 0.1.2
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); Brioche Q3, 2026-11-02
 */
"use client";

import type { ReactNode } from "react";
import { LogOut, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { shortAddress } from "@/lib/brot";
import type { AdminSession } from "../access/session";
import { useAdminSignIn } from "../access/use-admin-sign-in";
import { NoticeBell } from "../brioche/bell";
import { ADMIN } from "../copy";
import { Sidebar } from "./sidebar";

const clock = (seconds: number) =>
  new Date(seconds * 1_000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

type ShellProps = { session: AdminSession; role: string | null; children: ReactNode };

export function AdminShell({ session, role, children }: ShellProps) {
  const { signOut } = useAdminSignIn();
  return (
    <div className="grid grid-cols-1 gap-5 py-4 min-[900px]:grid-cols-[220px_minmax(0,1fr)] min-[900px]:gap-8">
      <aside className="min-w-0 space-y-4 min-[900px]:sticky min-[900px]:top-24 min-[900px]:self-start">
        <p className="m-0 flex items-center gap-2 font-display text-xl font-bold">
          <ShieldCheck className="size-5 text-accent" aria-hidden="true" />
          {ADMIN.title}
        </p>
        <Sidebar />
      </aside>
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-end gap-3 text-sm text-muted">
          <span>
            {ADMIN.shell.signedInAs}{" "}
            {role ? (
              <>
                {ADMIN.shell.as}{" "}
                <strong className="font-semibold text-text" data-testid="admin-role">
                  {role}
                </strong>{" "}
                ·{" "}
              </>
            ) : null}
            <code className="text-text">{shortAddress(session.wallet)}</code>{" "}
            <span suppressHydrationWarning>{ADMIN.shell.until(clock(session.expiresAt))}</span>
          </span>
          <NoticeBell />
          <Button variant="secondary" small onClick={signOut}>
            <LogOut className="size-3.5" aria-hidden="true" />
            {ADMIN.shell.signOut}
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}
