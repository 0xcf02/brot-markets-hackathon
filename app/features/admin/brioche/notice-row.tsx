/**
 * Purpose: one notice in the inbox: unread ones marked with a dot and in bold, its title and lines (the service's
 *          Portuguese), who did it (a role, or "Pretzel for CTO") and when; a click marks it read and opens its card
 *          (or its board); "Mark as read" without leaving. A notice with no card or board only marks itself read.
 * Version: 0.1.0
 * Sprint:  Brioche Q3 (docs/technical/BRIOCHE.md §2.2), 2026-11-02
 */
"use client";

import { Check } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { actorName, when } from "./bits";
import { NOTICES } from "./copy-notices";
import type { Notice } from "./notice-types";
import type { Member } from "./types";

type Props = {
  notice: Notice;
  members: readonly Member[];
  onOpen: (notice: Notice) => void;
  onRead: (notice: Notice) => void;
};

export function NoticeRow({ notice, members, onOpen, onRead }: Props) {
  const unread = notice.readAt === null;
  return (
    <li
      className={cx(
        "flex min-w-0 items-start gap-3 rounded-[var(--r)] border px-3 py-2.5",
        unread ? "border-line-strong bg-raised" : "border-line",
      )}
      data-testid="brioche-notice"
    >
      <span
        className={cx("mt-2 size-2 shrink-0 rounded-full", unread ? "bg-accent" : "bg-transparent")}
        aria-hidden="true"
      />
      <button type="button" onClick={() => onOpen(notice)} className="grid min-w-0 flex-1 gap-0.5 text-left">
        <span className={cx("min-w-0 break-words text-sm", unread ? "font-semibold text-text" : "text-muted")}>
          {unread ? <span className="sr-only">{NOTICES.inbox.unread}: </span> : null}
          {notice.title}
        </span>
        {notice.lines.map((line, i) => (
          <span key={i} className="min-w-0 break-words text-sm text-muted">
            {line}
          </span>
        ))}
        <span className="text-xs text-dim" suppressHydrationWarning>
          {notice.actor ? `${NOTICES.inbox.by(actorName(members, notice.actor))} · ` : ""}
          {when(notice.updatedAt)}
        </span>
      </button>
      {unread ? (
        <button
          type="button"
          onClick={() => onRead(notice)}
          aria-label={NOTICES.inbox.read}
          title={NOTICES.inbox.read}
          className="grid size-9 shrink-0 place-items-center rounded-sm text-dim hover:bg-row-hover hover:text-text"
        >
          <Check className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}
