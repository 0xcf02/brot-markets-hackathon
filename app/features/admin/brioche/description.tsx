/**
 * Purpose: a card's description in Markdown: shown rendered (the panel's own Markdown subset, as React text, so
 *          nothing in it can become markup), and edited in a text area with Write and Preview tabs; Save sends it,
 *          Cancel puts it back. While it is being edited, a change from someone else does not replace it: the panel
 *          says so instead (card-panel.tsx).
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useState } from "react";
import { AlignLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { SummaryView } from "../discord/summary-view";
import { BRIOCHE } from "./copy";

type Props = { value: string; editing: boolean; onEdit: (on: boolean) => void; onSave: (text: string) => Promise<void> };

export function Description({ value, editing, onEdit, onSave }: Props) {
  const [draft, setDraft] = useState(value);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [busy, setBusy] = useState(false);
  const start = () => {
    setDraft(value);
    setTab("write");
    onEdit(true);
  };
  return (
    <section className="grid min-w-0 grid-cols-1 gap-2">
      <div className="flex items-center gap-2">
        <h3 className="m-0 flex items-center gap-2 font-display text-lg font-bold">
          <AlignLeft className="size-4 text-dim" aria-hidden="true" />
          {BRIOCHE.card.description}
        </h3>
        {!editing ? (
          <Button variant="secondary" small onClick={start} className="ml-auto">
            {BRIOCHE.card.edit}
          </Button>
        ) : (
          <span className="ml-auto flex gap-1" role="tablist">
            {(["write", "preview"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cx("rounded-sm px-2.5 py-1 text-xs font-semibold", tab === t ? "bg-pressed-bg text-text" : "text-dim")}
              >
                {t === "write" ? BRIOCHE.card.write : BRIOCHE.card.preview}
              </button>
            ))}
          </span>
        )}
      </div>
      {!editing ? (
        <button type="button" onClick={start} className="rounded-[var(--r)] px-1 py-1 text-left hover:bg-row-hover">
          {value.trim() ? <SummaryView markdown={value} /> : <p className="m-0 text-sm text-dim">{BRIOCHE.card.descriptionEmpty}</p>}
        </button>
      ) : (
        <>
          {tab === "write" ? (
            <textarea
              autoFocus
              rows={9}
              maxLength={20_000}
              value={draft}
              aria-label={BRIOCHE.card.description}
              onChange={(e) => setDraft(e.target.value)}
              className="w-full resize-y rounded-[var(--r)] border border-field-line bg-panel px-3 py-2 font-mono text-[13px] leading-relaxed text-text outline-none focus:border-accent"
            />
          ) : (
            <div className="min-h-40 rounded-[var(--r)] border border-line px-3 py-2">
              {draft.trim() ? <SummaryView markdown={draft} /> : <p className="m-0 text-sm text-dim">{BRIOCHE.card.descriptionEmpty}</p>}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              small
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onSave(draft);
                setBusy(false);
              }}
            >
              {busy ? BRIOCHE.card.saving : BRIOCHE.card.save}
            </Button>
            <Button variant="quiet" small onClick={() => onEdit(false)}>
              {BRIOCHE.board.cancel}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
