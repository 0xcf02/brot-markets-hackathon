/**
 * Purpose: the Calendar's parts (calendar-view.tsx): a day, which takes a dropped card (a cell of the month, or a row
 *          of the phone's week), today marked; the "no due date" tray, which also takes a card to clear its date; and a
 *          card's chip, dragged by mouse or touch, opened by a click or Enter, moved a day with Shift and the left or
 *          right arrow and a week with up or down, its labels as a thin bar and its people's marks.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { CheckCircle2 } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { People } from "./bits";
import type { Day } from "./calendar-logic";
import { VIEWS_COPY } from "./copy-views";
import { PALETTE } from "./palette";
import type { CardFront, Label, Member } from "./types";

const C = VIEWS_COPY.calendar;
type Parts = {
  labels: ReadonlyMap<string, Label>;
  members: Member[];
  onOpen: (cardId: string) => void;
  onShift: (card: CardFront, step: number) => void;
};
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function Chip({ card, labels, members, onOpen, onShift }: Parts & { card: CardFront }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: card.id });
  const first = card.labels.map((id) => labels.get(id)).find(Boolean);
  return (
    <li className="list-none">
      <button
        ref={setNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        data-card-id={card.id}
        onClick={() => onOpen(card.id)}
        onKeyDown={(e) => {
          if (e.shiftKey && STEPS[e.key] !== undefined) {
            e.preventDefault();
            onShift(card, STEPS[e.key]);
          }
        }}
        style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
        className={cx(
          "flex w-full touch-manipulation items-center gap-1.5 rounded-sm border border-line bg-panel px-1.5 py-1 text-left text-xs",
          "hover:border-line-strong focus-visible:border-accent",
          isDragging && "relative z-20 border-accent shadow-[var(--shadow-pop)]",
          card.doneAt !== null && "opacity-70",
        )}
      >
        {first ? <span className="h-3 w-1 shrink-0 rounded-full" style={{ background: PALETTE[first.color].bar }} aria-hidden="true" /> : null}
        {card.doneAt !== null ? <CheckCircle2 className="size-3 shrink-0 text-yes-fg" aria-label={VIEWS_COPY.list.done} /> : null}
        <span className={cx("min-w-0 flex-1 truncate font-medium", card.doneAt !== null && "line-through")}>{card.title}</span>
        <People wallets={card.people} members={members} />
      </button>
    </li>
  );
}

export function DayCell({ day, cards, row, ...parts }: Parts & { day: Day; cards: CardFront[]; row: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: String(day.start) });
  const label = new Date(day.start).toLocaleDateString(undefined, { weekday: row ? "short" : undefined, day: "numeric", month: "short" });
  return (
    <div
      ref={setNodeRef}
      data-card-column={day.key}
      className={cx(
        "min-w-0 rounded-sm border p-1",
        row ? "grid grid-cols-[72px_minmax(0,1fr)] items-start gap-2 py-2" : "min-h-28",
        day.inMonth || row ? "border-line bg-panel" : "border-transparent bg-raised/40",
        isOver && "border-accent",
      )}
    >
      <span
        className={cx("block px-1 text-xs font-semibold", day.today ? "text-accent" : day.inMonth || row ? "text-muted" : "text-dim")}
        aria-current={day.today ? "date" : undefined}
        suppressHydrationWarning
      >
        {row ? label : new Date(day.start).getDate()}
        <span className="sr-only">{row ? "" : ` ${label}`}</span>
      </span>
      <ul className="m-0 grid gap-1 p-0">
        {cards.map((c) => (
          <Chip key={c.id} card={c} {...parts} />
        ))}
      </ul>
    </div>
  );
}

export function Tray({ cards, ...parts }: Parts & { cards: CardFront[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: "tray" });
  return (
    <aside
      ref={setNodeRef}
      data-card-column="tray"
      aria-label={C.tray}
      className={cx("content-start rounded-[var(--r-lg)] border border-dashed p-3", isOver ? "border-accent" : "border-line-strong")}
    >
      <h3 className="m-0 font-display text-lg font-bold">{C.tray}</h3>
      <p className="m-0 mb-2 text-xs text-muted">{cards.length ? C.trayText : C.trayEmpty}</p>
      <ul className="m-0 grid max-h-[60vh] gap-1 overflow-y-auto p-0">
        {cards.map((c) => (
          <Chip key={c.id} card={c} {...parts} />
        ))}
      </ul>
    </aside>
  );
}
