/**
 * Purpose: the inline "add" of the board, for a card at the end of a list and for a new list: a quiet button that opens
 *          into a field, Enter to add (and the field stays open for the next one, as in Trello), Escape or Cancel to
 *          close. Empty text adds nothing.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { BRIOCHE } from "./copy";

type Props = { label: string; placeholder: string; max: number; onAdd: (text: string) => void; wide?: boolean };

export function Composer({ label, placeholder, max, onAdd, wide }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (t) onAdd(t);
    setText("");
  };
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          "flex min-h-10 w-full items-center gap-2 rounded-[var(--r)] px-3 text-sm font-medium text-dim",
          "hover:bg-row-hover hover:text-text",
          wide && "border border-dashed border-line-strong bg-panel/40",
        )}
      >
        <Plus className="size-4" aria-hidden="true" />
        {label}
      </button>
    );
  return (
    <form
      className="grid min-w-0 grid-cols-1 gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <textarea
        autoFocus
        rows={2}
        maxLength={max}
        value={text}
        aria-label={label}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            add();
          }
          if (e.key === "Escape") setOpen(false);
        }}
        className="w-full resize-none rounded-[var(--r)] border border-field-line bg-panel px-3 py-2 text-sm text-text outline-none focus:border-accent"
      />
      <div className="flex gap-2">
        <button type="submit" className="min-h-9 rounded-sm bg-cta-bg px-3 text-[13px] font-semibold text-on-accent hover:bg-cta-hover">
          {BRIOCHE.board.add}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-9 px-3 text-[13px] text-muted hover:text-text">
          {BRIOCHE.board.cancel}
        </button>
      </div>
    </form>
  );
}
