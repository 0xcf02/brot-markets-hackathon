/**
 * Purpose: a list's menu: rename it, set or clear its card limit, move it left or right (the keyboard's way to order
 *          lists, besides dragging their handle), follow or unfollow it (Q3), and archive it. A plain disclosure: a
 *          button and the panel below it, closed by Escape, by a click outside, or by choosing.
 * Version: 0.2.0
 * Sprint:  Brioche Q1, 2026-11-01; Q3, 2026-11-02
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, ArrowLeft, ArrowRight, Bell, Gauge, MoreHorizontal, Pencil } from "lucide-react";

import { BRIOCHE } from "./copy";
import { NOTICES } from "./copy-notices";
import type { List } from "./types";

type Props = {
  list: List;
  onRename: () => void;
  onLimit: (limit: number | null) => void;
  onMove: (step: -1 | 1) => void;
  onArchive: () => void;
  first: boolean;
  last: boolean;
  following: boolean;
  onFollow: () => void;
};

const item =
  "flex min-h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-sm text-muted hover:bg-row-hover hover:text-text disabled:opacity-40";

export function ListMenu({ list, onRename, onLimit, onMove, onArchive, first, last, following, onFollow }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    const opts = { capture: true };
    document.addEventListener("mousedown", close, opts);
    document.addEventListener("keydown", close, opts);
    const off = () => {
      for (const kind of ["mousedown", "keydown"] as const) document.removeEventListener(kind, close, opts);
    };
    return off;
  }, [open]);
  const choose = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={BRIOCHE.board.listMenu(list.title)}
        onClick={() => setOpen((o) => !o)}
        className="grid size-8 place-items-center rounded-sm text-dim hover:bg-row-hover hover:text-text"
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div className="absolute right-0 top-9 z-20 grid w-56 gap-0.5 rounded-[var(--r)] border border-line bg-panel p-1.5 shadow-[var(--shadow-pop)]">
          <button type="button" className={item} onClick={choose(onRename)}>
            <Pencil className="size-4" aria-hidden="true" /> {BRIOCHE.board.rename}
          </button>
          <label className="flex min-h-9 items-center gap-2 px-2.5 text-sm text-muted">
            <Gauge className="size-4" aria-hidden="true" /> {BRIOCHE.board.limit}
            <select
              className="ml-auto rounded-sm border border-field-line bg-panel px-1 py-0.5 text-text"
              value={list.wipLimit ?? ""}
              onChange={(e) => onLimit(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">{BRIOCHE.board.noLimit}</option>
              {[1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={item} disabled={first} onClick={choose(() => onMove(-1))}>
            <ArrowLeft className="size-4" aria-hidden="true" /> {BRIOCHE.board.moveLeft}
          </button>
          <button type="button" className={item} disabled={last} onClick={choose(() => onMove(1))}>
            <ArrowRight className="size-4" aria-hidden="true" /> {BRIOCHE.board.moveRight}
          </button>
          <button type="button" className={item} aria-pressed={following} onClick={choose(onFollow)}>
            <Bell className="size-4" aria-hidden="true" /> {following ? NOTICES.follow.listOn : NOTICES.follow.list}
          </button>
          <button type="button" className={`${item} text-error hover:text-error`} onClick={choose(onArchive)}>
            <Archive className="size-4" aria-hidden="true" /> {BRIOCHE.board.archive}
          </button>
        </div>
      ) : null}
    </div>
  );
}
