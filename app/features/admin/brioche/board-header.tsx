/**
 * Purpose: a board's header: back to the boards, its band colour and title, its menu (board-menu.tsx), its archive
 *          (board-archive.tsx), from Q3 "Follow board" (follow-button.tsx), and the live state at the far end.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01 (out of board-view.tsx in Q3, 2026-11-02)
 */
"use client";

import Link from "next/link";
import { ArrowLeft, Radio } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { BoardArchive } from "./board-archive";
import { BoardMenu } from "./board-menu";
import { BRIOCHE } from "./copy";
import { BoardFollow } from "./follow-button";
import { PALETTE } from "./palette";
import type { Board, Color } from "./types";

type Props = {
  board: Board;
  live: boolean;
  following: boolean;
  onFollow: () => void;
  onPatch: (patch: { title?: string; color?: Color; archived?: boolean }) => Promise<string | null>;
  onRestored: () => void;
};

export function BoardHeader({ board, live, following, onFollow, onPatch, onRestored }: Props) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Link href="/admin/brioche" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {BRIOCHE.board.back}
      </Link>
      <span className="h-7 w-1.5 rounded-full" style={{ background: PALETTE[board.color].bar }} aria-hidden="true" />
      <h1 className="m-0 min-w-0 truncate font-display text-3xl font-bold">{board.title}</h1>
      <BoardMenu board={board} onPatch={onPatch} />
      <BoardArchive boardId={board.id} onRestored={onRestored} />
      <BoardFollow on={following} onToggle={onFollow} />
      <span
        className={cx("ml-auto inline-flex items-center gap-1.5 text-xs font-semibold", live ? "text-yes-fg" : "text-dim")}
        role="status"
      >
        <Radio className={cx("size-3.5", live && "motion-safe:animate-pulse")} aria-hidden="true" />
        {live ? BRIOCHE.live.on : BRIOCHE.live.off}
      </span>
    </header>
  );
}
