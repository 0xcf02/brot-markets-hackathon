/**
 * Purpose: the right column of an open card (below the content on a phone, within reach of the thumb): Done, the
 *          people (the team's marks, toggled; a role, never a name), the labels (the board's, toggled, each nameable
 *          in place), the start and due dates in the browser's own time zone, and the link and the archive. From Q2,
 *          "Save as template" (a template card says it is one, and its archive removes the template). From Q3, follow
 *          and silence the card, above the link. From Q4 the people, labels and dates are named (`data-card-section`)
 *          for the M, L and D keys.
 * Version: 0.4.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02; Q4, 2026-11-02
 */
"use client";

import { type ReactNode, useState } from "react";
import { Archive, Check, Copy, Link2, Tag, Users, CalendarDays } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api } from "./api";
import { cx } from "@/components/ui/cx";
import { Mark } from "./bits";
import { BRIOCHE } from "./copy";
import { PARTS } from "./copy-parts";
import { fromLocalInput, toggled, toLocalInput } from "./logic";
import { PALETTE } from "./palette";
import type { Card, CardPatch, Label, Member } from "./types";

type Props = {
  card: Card;
  members: readonly Member[];
  labels: Label[];
  onPatch: (patch: CardPatch) => void;
  onNameLabel: (label: Label, name: string) => void;
  onCopyLink: () => void;
  /** Follow and silence (Q3, follow-button.tsx). */
  follow: ReactNode;
};

const heading = "m-0 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-dim";
const chip = "inline-flex min-h-9 items-center gap-2 rounded-full border px-2.5 text-sm";

export function CardSide({ card, members, labels, onPatch, onNameLabel, onCopyLink, follow }: Props) {
  const [copied, setCopied] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [template, setTemplate] = useState<string | null>(null);
  const saveTemplate = async () => {
    const r = await api("POST", `cards/${card.id}/template`, {});
    setTemplate(r.ok ? PARTS.template.saved : r.refusal.message);
  };
  const done = card.doneAt !== null;
  return (
    <aside className="grid min-w-0 grid-cols-1 content-start gap-5">
      <button
        type="button"
        aria-pressed={done}
        onClick={() => onPatch({ done: !done })}
        className={cx(
          "flex min-h-11 items-center justify-center gap-2 rounded-[var(--r)] border text-sm font-semibold",
          done ? "border-transparent bg-yes-bg text-yes-fg" : "border-line-strong text-text hover:bg-row-hover",
        )}
      >
        <Check className="size-4" aria-hidden="true" />
        {done ? BRIOCHE.card.done : BRIOCHE.card.markDone}
      </button>

      <section className="grid min-w-0 grid-cols-1 gap-2" data-card-section="people">
        <h3 className={heading}><Users className="size-3.5" aria-hidden="true" />{BRIOCHE.card.people}</h3>
        <div className="flex flex-wrap gap-1.5">
          {members.map((m) => {
            const on = card.people.includes(m.wallet);
            return (
              <button
                key={m.wallet}
                type="button"
                aria-pressed={on}
                onClick={() => onPatch({ people: toggled(card.people, m.wallet) })}
                className={cx(chip, on ? "border-accent bg-[var(--spot)] text-text" : "border-line text-muted hover:border-line-strong")}
              >
                <Mark label={m.role} />
                {m.role}
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid min-w-0 grid-cols-1 gap-2" data-card-section="labels">
        <h3 className={heading}><Tag className="size-3.5" aria-hidden="true" />{BRIOCHE.card.labels}</h3>
        <div className="flex flex-wrap gap-1.5">
          {labels.map((l) => {
            const on = card.labels.includes(l.id);
            const swatch = PALETTE[l.color];
            if (naming === l.id)
              return (
                <input
                  key={l.id}
                  autoFocus
                  maxLength={30}
                  defaultValue={l.name}
                  aria-label={BRIOCHE.card.labelName}
                  onBlur={(e) => {
                    setNaming(null);
                    if (e.target.value.trim() !== l.name) onNameLabel(l, e.target.value.trim());
                  }}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className="min-h-9 w-32 rounded-full border border-accent bg-panel px-3 text-sm text-text outline-none"
                />
              );
            return (
              <button
                key={l.id}
                type="button"
                aria-pressed={on}
                title="Double-click to name"
                onClick={() => onPatch({ labels: toggled(card.labels, l.id) })}
                onDoubleClick={() => setNaming(l.id)}
                className={cx(chip, "font-semibold", on ? "border-transparent" : "border-line opacity-70 hover:opacity-100")}
                style={on ? { background: swatch.bg, color: swatch.fg } : undefined}
              >
                <span className="size-2.5 rounded-full" style={{ background: swatch.bar }} aria-hidden="true" />
                {l.name || swatch.name}
                {on ? <Check className="size-3.5" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid min-w-0 grid-cols-1 gap-2" data-card-section="dates">
        <h3 className={heading}><CalendarDays className="size-3.5" aria-hidden="true" />{BRIOCHE.card.dates}</h3>
        {(["startAt", "dueAt"] as const).map((field) => (
          <label key={field} className="grid min-w-0 grid-cols-1 gap-1 text-xs text-muted">
            {field === "startAt" ? BRIOCHE.card.start : BRIOCHE.card.due}
            <span className="flex gap-1.5">
              <input
                type="datetime-local"
                value={toLocalInput(card[field])}
                onChange={(e) => onPatch({ [field]: fromLocalInput(e.target.value) })}
                className="min-h-10 min-w-0 flex-1 rounded-sm border border-field-line bg-panel px-2 text-sm text-text [color-scheme:inherit]"
              />
              {card[field] !== null ? (
                <Button variant="quiet" small onClick={() => onPatch({ [field]: null })}>
                  {BRIOCHE.card.clear}
                </Button>
              ) : null}
            </span>
          </label>
        ))}
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-line pt-4">{follow}</div>
      <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-line pt-4">
        <Button
          variant="secondary"
          onClick={() => {
            onCopyLink();
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
        >
          <Link2 className="size-4" aria-hidden="true" />
          {copied ? BRIOCHE.card.copied : BRIOCHE.card.copyLink}
        </Button>
        {card.isTemplate ? (
          <p className="m-0 text-xs text-dim">{PARTS.template.is}</p>
        ) : (
          <Button variant="secondary" onClick={() => void saveTemplate()}>
            <Copy className="size-4" aria-hidden="true" />
            {template ?? PARTS.template.save}
          </Button>
        )}
        <Button variant="secondary" onClick={() => onPatch({ archived: true })}>
          <Archive className="size-4" aria-hidden="true" />
          {card.isTemplate ? PARTS.template.remove : BRIOCHE.card.archive}
        </Button>
      </div>
    </aside>
  );
}
