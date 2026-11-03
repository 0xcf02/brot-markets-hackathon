/**
 * Purpose: the inline "add" of the board, for a card at the end of a list and for a new list: a quiet button that opens
 *          into a field, Enter to add (and the field stays open for the next one, as in Trello), Escape or Cancel to
 *          close. Empty text adds nothing. With templates (Q2), a card may start from one of the board's templates.
 *          From Q4 its button carries a name (`data-composer`), so the N key finds the first list's.
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q4, 2026-11-02
 */
"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { BRIOCHE } from "./copy";
import { PARTS } from "./copy-parts";
import type { Template } from "./types";

type Props = {
  label: string;
  placeholder: string;
  max: number;
  onAdd: (text: string, templateId?: string) => void;
  wide?: boolean;
  templates?: Template[];
  /** What the button adds, for the keyboard shortcuts (Q4). */
  name?: string;
};

export function Composer({ label, placeholder, max, onAdd, wide, templates = [], name }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [template, setTemplate] = useState("");
  const add = () => {
    const t = text.trim();
    if (t) onAdd(t, templates.some((x) => x.id === template) ? template : undefined);
    setText("");
  };
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        data-composer={name}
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
      {templates.length ? (
        <select
          value={template}
          aria-label={PARTS.template.from}
          onChange={(e) => setTemplate(e.target.value)}
          className="min-h-9 rounded-sm border border-field-line bg-panel px-2 text-[13px] text-muted"
        >
          <option value="">{PARTS.template.blank}</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {PARTS.template.from}: {t.title}
            </option>
          ))}
        </select>
      ) : null}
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
