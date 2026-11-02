/**
 * Purpose: the archived boards, under the board list: closed until asked for, then read from the board's service
 *          (`boards?archived=1`), each with its colour band and a Restore button that puts it back in the list.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-02
 */
"use client";

import { useState } from "react";
import { Archive, ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { api } from "./api";
import { BRIOCHE } from "./copy";
import { PALETTE } from "./palette";
import type { Board } from "./types";

const B = BRIOCHE.boards;

export function ArchivedBoards({ onRestored }: { onRestored: (board: Board) => void }) {
  const [open, setOpen] = useState(false);
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setOpen(!open);
    if (open) return;
    setBoards(null);
    setError(null);
    const r = await api<{ boards: Board[] }>("GET", "boards?archived=1");
    if (r.ok) setBoards(r.data.boards);
    else setError(r.refusal.message);
  };

  const restore = async (b: Board) => {
    const r = await api<Board>("PATCH", `boards/${b.id}`, { archived: false });
    if (!r.ok) return setError(r.refusal.message);
    setBoards((all) => (all ?? []).filter((x) => x.id !== b.id));
    onRestored({ ...b, archivedAt: null });
  };

  return (
    <section className="space-y-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => void toggle()}
        className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-dim hover:text-text"
      >
        <Archive className="size-3.5" aria-hidden="true" />
        {B.archived}
        <ChevronDown className={cx("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open ? (
        error ? (
          <p className="m-0 text-sm text-error">{error}</p>
        ) : boards === null ? (
          <p className="m-0 text-sm text-dim">{B.loading}</p>
        ) : boards.length === 0 ? (
          <p className="m-0 text-sm text-dim">{B.archivedNone}</p>
        ) : (
          <ul className="m-0 grid min-w-0 max-w-xl grid-cols-1 gap-2 p-0">
            {boards.map((b) => (
              <li
                key={b.id}
                className="relative flex list-none items-center gap-3 overflow-hidden rounded-[var(--r)] border border-line bg-panel py-2 pl-5 pr-2"
              >
                <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: PALETTE[b.color].bar }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-muted">{b.title}</span>
                <Button variant="secondary" small onClick={() => void restore(b)}>
                  {B.restore}
                </Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
