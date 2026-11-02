/**
 * Purpose: a card's front on the board: its labels as thin bars, its title, and a line with its due date (with the
 *          state in words), a mark when it has a description, and its people. The whole tile is the drag handle (mouse,
 *          touch, keyboard) and a button that opens the card; while it is lifted it rises a little, and its place in
 *          the column stays open as an outline. The movement is off under prefers-reduced-motion.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlignLeft, Sparkles } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { Due, LabelBar, People } from "./bits";
import { BRIOCHE } from "./copy";
import { dueState } from "./logic";
import type { CardFront, Label, Member } from "./types";
import { cardKey } from "./use-board-dnd";

type Props = {
  card: CardFront;
  labels: ReadonlyMap<string, Label>;
  members: readonly Member[];
  now: number;
  onOpen: (id: string) => void;
};

export function CardFace({ card, labels, members, now, lifted }: Omit<Props, "onOpen"> & { lifted?: boolean }) {
  const due = dueState(card, now);
  const tags = card.labels.map((id) => labels.get(id)).filter((l): l is Label => Boolean(l));
  return (
    <div
      className={cx(
        "grid gap-2 rounded-[var(--r)] border border-line bg-panel px-3 py-2.5 text-left",
        "transition-[border-color,box-shadow,transform] duration-150 motion-reduce:transition-none",
        "group-hover:border-line-strong group-focus-visible:border-accent",
        lifted && "rotate-[1.5deg] border-accent shadow-[var(--shadow-pop)]",
        card.doneAt !== null && "opacity-75",
      )}
    >
      {tags.length ? (
        <span className="flex flex-wrap gap-1">
          {tags.map((l) => (
            <LabelBar key={l.id} label={l} />
          ))}
        </span>
      ) : null}
      <span className={cx("text-sm font-medium leading-snug text-text", card.doneAt !== null && "line-through decoration-dim")}>
        {card.title}
      </span>
      {due || card.hasDescription || card.people.length || card.createdBy.startsWith("pretzel:") ? (
        <span className="flex items-center gap-2 text-dim">
          {due && card.dueAt !== null ? <Due dueAt={card.dueAt} state={due} /> : null}
          {card.hasDescription ? <AlignLeft className="size-3.5" aria-label={BRIOCHE.card.description} /> : null}
          {card.createdBy.startsWith("pretzel:") ? <Sparkles className="size-3.5 text-accent" aria-label="Pretzel" /> : null}
          <span className="ml-auto">
            <People wallets={card.people} members={members} />
          </span>
        </span>
      ) : null}
    </div>
  );
}

export function CardTile(props: Props) {
  const { card, onOpen } = props;
  const temp = card.id.startsWith("new-");
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: cardKey(card.id),
    disabled: temp,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx("list-none", isDragging && "opacity-40", temp && "animate-pulse")}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`${card.title}. ${BRIOCHE.card.open(card.shortId)}`}
        // Space lifts the card (the keyboard drag), so its keyup's click must not open it: a click opens only from a
        // pointer (detail > 0), and Enter opens from the keyboard.
        onClick={(e) => e.detail > 0 && !temp && onOpen(card.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !temp && !isDragging) {
            e.preventDefault();
            onOpen(card.id);
            return;
          }
          listeners?.onKeyDown?.(e);
        }}
        className="group block w-full cursor-grab touch-manipulation rounded-[var(--r)] outline-none active:cursor-grabbing"
        data-testid="brioche-card"
      >
        <CardFace {...props} />
      </button>
    </li>
  );
}
