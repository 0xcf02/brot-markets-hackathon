/**
 * Purpose: the tabs at the top of a board (docs/technical/BRIOCHE.md, Q4): Board, List and Calendar, each with its key
 *          (1 to 3), the chosen one marked; and the link to "My cards" (4), the page across every board.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import Link from "next/link";
import { CalendarDays, CheckSquare, ListChecks, SquareKanban } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { VIEWS_COPY } from "./copy-views";
import type { ViewName } from "./filters";

const T = VIEWS_COPY.tabs;
const TABS = [
  { id: "board", label: T.board, Icon: SquareKanban, key: "1" },
  { id: "list", label: T.list, Icon: ListChecks, key: "2" },
  { id: "calendar", label: T.calendar, Icon: CalendarDays, key: "3" },
] as const;

const tab = "-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 px-3 text-sm font-semibold";
const kbd = "hidden rounded-sm border border-line px-1 font-mono text-[10px] text-dim sm:inline";

export function ViewTabs({ view, onView }: { view: ViewName; onView: (v: ViewName) => void }) {
  return (
    <nav aria-label={T.label} className="flex flex-wrap items-center gap-1 border-b border-line" data-testid="brioche-views">
      {TABS.map(({ id, label, Icon, key }) => (
        <button
          key={id}
          type="button"
          aria-current={view === id ? "page" : undefined}
          onClick={() => onView(id)}
          className={cx(tab, view === id ? "border-accent text-text" : "border-transparent text-muted hover:text-text")}
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
          <kbd className={kbd}>{key}</kbd>
        </button>
      ))}
      <Link href="/admin/brioche/me" className={cx(tab, "ml-auto border-transparent text-muted hover:text-text")}>
        <CheckSquare className="size-4" aria-hidden="true" />
        {T.mine}
        <kbd className={kbd}>4</kbd>
      </Link>
    </nav>
  );
}
