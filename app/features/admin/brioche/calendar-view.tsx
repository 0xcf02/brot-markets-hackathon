/**
 * Purpose: the Calendar view (docs/technical/BRIOCHE.md, Q4): the month as a grid from Monday with each card on its due
 *          day, or on a phone the week as a list; months (or weeks) stepped, back to today. A card dragged (mouse or
 *          touch) to another day takes that day and keeps its time; dragged from the "no due date" tray it gets 18:00;
 *          dragged onto the tray it loses its date. From the keyboard, Shift with the arrows moves a card a day or a
 *          week (calendar-parts.tsx). Every move is said aloud. Only the cards that pass the filters show.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { DndContext, type DragEndEvent, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { shortDate } from "./bits";
import { byDay, dayAfter, monthGrid, onDay, weekOf } from "./calendar-logic";
import { DayCell, Tray } from "./calendar-parts";
import { VIEWS_COPY } from "./copy-views";
import type { CardFront, CardPatch, Label, Member } from "./types";

const C = VIEWS_COPY.calendar;
const PHONE = "(max-width: 639px)";
const subscribe = (on: () => void) => {
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", on);
  return () => m.removeEventListener("change", on);
};
const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);

type Props = {
  cards: CardFront[];
  labels: ReadonlyMap<string, Label>;
  members: Member[];
  now: number;
  onOpen: (cardId: string) => void;
  onPatch: (card: CardFront, patch: CardPatch) => void;
};

const nav = "grid size-9 place-items-center rounded-sm border border-line text-muted hover:text-text";

export function CalendarView({ cards, labels, members, now, onOpen, onPatch }: Props) {
  const phone = usePhone();
  const [anchor, setAnchor] = useState(now);
  const [said, setSaid] = useState("");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );
  const days = useMemo(() => byDay(cards), [cards]);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const a = new Date(anchor);
  const weeks = phone ? [weekOf(anchor, now)] : monthGrid(a.getFullYear(), a.getMonth(), now);

  const move = (card: CardFront, dayStart: number | null) => {
    const dueAt = dayStart === null ? null : onDay(card.dueAt, dayStart);
    if (dueAt === card.dueAt) return;
    onPatch(card, { dueAt });
    setSaid(C.moved(card.title, dueAt === null ? C.tray : shortDate(dueAt)));
  };
  const shift = (card: CardFront, step: number) => {
    move(card, dayAfter(card.dueAt ?? now, step));
    setTimeout(() => document.querySelector<HTMLElement>(`[data-card-id="${card.id}"]`)?.focus(), 50);
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const card = byId.get(String(active.id));
    if (!card || !over) return;
    move(card, over.id === "tray" ? null : Number(over.id));
  };
  const step = (n: number) =>
    setAnchor(phone ? dayAfter(anchor, 7 * n) : new Date(a.getFullYear(), a.getMonth() + n, 1).getTime());
  const title = a.toLocaleDateString(undefined, phone ? { day: "numeric", month: "short" } : { month: "long", year: "numeric" });
  const parts = { labels, members, onOpen, onShift: shift };

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_240px]" data-testid="brioche-calendar">
        <section aria-label={C.label} className="min-w-0">
          <div className="mb-2 flex items-center gap-2">
            <button type="button" onClick={() => step(-1)} aria-label={phone ? C.prevWeek : C.prev} className={nav}>
              <ArrowLeft className="size-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => step(1)} aria-label={phone ? C.nextWeek : C.next} className={nav}>
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
            <h2 className="m-0 font-display text-xl font-bold capitalize" suppressHydrationWarning>
              {title}
            </h2>
            <button type="button" onClick={() => setAnchor(now)} className="ml-auto min-h-9 rounded-sm border border-line px-3 text-sm text-muted hover:text-text">
              {C.today}
            </button>
          </div>
          <p className="sr-only">{C.keyboard}</p>
          {phone ? null : (
            <div className="grid grid-cols-7 gap-1 pb-1 text-center text-xs font-semibold uppercase tracking-wide text-dim" aria-hidden="true">
              {C.weekdays.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
          )}
          <div className={phone ? "grid grid-cols-1 gap-1" : "grid grid-cols-7 gap-1"}>
            {weeks.flat().map((day) => (
              <DayCell key={day.key} day={day} cards={days.get(day.key) ?? []} row={phone} {...parts} />
            ))}
          </div>
        </section>
        <Tray cards={days.get("") ?? []} {...parts} />
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
    </DndContext>
  );
}
