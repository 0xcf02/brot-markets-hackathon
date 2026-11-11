/**
 * Purpose: a board's menu, beside its title: rename it, change its colour, and archive it after a confirmation (it
 *          leaves the board list for the three partners and can be restored from Archived boards). A plain
 *          disclosure, closed by Escape, by a click outside, or by choosing. `onPatch` answers a refusal's words or null.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-02
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, MoreHorizontal, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { BRIOCHE } from "./copy";
import { COLORS, PALETTE } from "./palette";
import type { Board, Color } from "./types";

type Patch = { title?: string; color?: Color; archived?: boolean };
type Props = { board: Board; onPatch: (patch: Patch) => Promise<string | null> };

const M = BRIOCHE.boardMenu;
const item =
  "flex min-h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-sm text-muted hover:bg-row-hover hover:text-text";

export function BoardMenu({ board, onPatch }: Props) {
  const [mode, setMode] = useState<"closed" | "menu" | "rename" | "archive">("closed");
  const [title, setTitle] = useState(board.title);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const open = mode !== "closed";

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setMode("closed");
    };
    const opts = { capture: true };
    document.addEventListener("mousedown", close, opts);
    document.addEventListener("keydown", close, opts);
    return () => {
      for (const kind of ["mousedown", "keydown"] as const) document.removeEventListener(kind, close, opts);
    };
  }, [open]);

  const send = async (patch: Patch) => {
    const refused = await onPatch(patch);
    setError(refused);
    if (!refused) setMode("closed");
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={M.open}
        onClick={() => {
          setError(null);
          setTitle(board.title);
          setMode(open ? "closed" : "menu");
        }}
        className="grid size-9 place-items-center rounded-sm text-dim hover:bg-row-hover hover:text-text"
      >
        <MoreHorizontal className="size-5" aria-hidden="true" />
      </button>
      {open ? (
        <div className="absolute left-0 top-10 z-30 grid w-[min(18rem,calc(100vw-32px))] gap-1 rounded-[var(--r)] border border-line bg-panel p-2 shadow-[var(--shadow-pop)]">
          {mode === "rename" ? (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const t = title.trim();
                if (t && t !== board.title) void send({ title: t });
                else setMode("closed");
              }}
            >
              <input
                autoFocus
                value={title}
                maxLength={80}
                aria-label={M.rename}
                onChange={(e) => setTitle(e.target.value)}
                className="min-h-10 rounded-[var(--r)] border border-field-line bg-panel px-3 text-sm text-text outline-none focus:border-accent"
              />
              <span className="flex gap-2">
                <Button type="submit" small disabled={!title.trim()}>
                  {M.save}
                </Button>
                <Button variant="secondary" small onClick={() => setMode("menu")}>
                  {BRIOCHE.board.cancel}
                </Button>
              </span>
            </form>
          ) : mode === "archive" ? (
            <div className="grid gap-2 p-1 text-sm" role="alert">
              {M.archiveAsk}
              <span className="flex gap-2">
                <Button small onClick={() => void send({ archived: true })}>
                  {M.archiveYes}
                </Button>
                <Button variant="secondary" small onClick={() => setMode("menu")}>
                  {BRIOCHE.board.cancel}
                </Button>
              </span>
            </div>
          ) : (
            <>
              <button type="button" className={item} onClick={() => setMode("rename")}>
                <Pencil className="size-4" aria-hidden="true" /> {M.rename}
              </button>
              <div className="px-2.5 pt-1 text-xs font-semibold uppercase tracking-wider text-dim">{M.color}</div>
              <div className="flex flex-wrap gap-1.5 px-2.5 pb-1" role="radiogroup" aria-label={M.color}>
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={board.color === c}
                    aria-label={PALETTE[c].name}
                    title={PALETTE[c].name}
                    onClick={() => void send({ color: c })}
                    className={cx(
                      "size-7 rounded-full border-2",
                      board.color === c ? "border-text" : "border-transparent hover:border-line-strong",
                    )}
                    style={{ background: PALETTE[c].bar }}
                  />
                ))}
              </div>
              <button type="button" className={`${item} text-error hover:text-error`} onClick={() => setMode("archive")}>
                <Archive className="size-4" aria-hidden="true" /> {M.archive}
              </button>
            </>
          )}
          {error ? <p className="m-0 px-2.5 pb-1 text-sm text-error">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
