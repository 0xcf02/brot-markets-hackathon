/**
 * Purpose: one list on the board: its header (a drag handle, the title, renamed in place, the count against its
 *          limit, in orange when passed, and its menu), its cards in order as a sortable column that also takes a card
 *          let go on its empty space, and the composer for a new card at its end. On a phone each column is most of
 *          the screen wide and the board scrolls sideways one column at a time. From Q3 its menu follows the list.
 * Version: 0.2.0
 * Sprint:  Brioche Q1, 2026-11-01; Q3, 2026-11-02
 */
"use client";

import { useState } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { CardTile } from "./card-tile";
import { Composer } from "./composer";
import { BRIOCHE } from "./copy";
import { ListMenu } from "./list-menu";
import type { CardFront, Label, List, Member, Template } from "./types";
import { cardKey, listKey } from "./use-board-dnd";

type Props = {
  list: List;
  cards: CardFront[];
  labels: ReadonlyMap<string, Label>;
  members: readonly Member[];
  now: number;
  first: boolean;
  last: boolean;
  onOpen: (id: string) => void;
  templates: Template[];
  onAdd: (title: string, templateId?: string) => void;
  onPatch: (patch: { title?: string; wipLimit?: number | null; archived?: boolean }) => void;
  onMove: (step: -1 | 1) => void;
  following: boolean;
  onFollow: (follow: boolean) => void;
};

export function Column(props: Props) {
  const { list, cards, labels, members, now, first, last, templates, onOpen, onAdd, onPatch, onMove } = props;
  const [renaming, setRenaming] = useState(false);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: listKey(list.id),
  });
  const over = list.wipLimit !== null && cards.length > list.wipLimit;
  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={list.title}
      className={cx(
        "flex max-h-full w-[min(84vw,300px)] shrink-0 snap-start flex-col rounded-[var(--r-lg)] border border-line bg-raised/60",
        isDragging && "opacity-50",
      )}
      data-testid="brioche-list"
    >
      <header className="flex items-center gap-1 px-2 pb-1 pt-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={BRIOCHE.board.dragList(list.title)}
          className="grid size-8 cursor-grab touch-manipulation place-items-center rounded-sm text-dim hover:text-text"
        >
          <GripVertical className="size-4" aria-hidden="true" />
        </button>
        {renaming ? (
          <input
            autoFocus
            defaultValue={list.title}
            maxLength={60}
            aria-label={BRIOCHE.board.rename}
            onBlur={(e) => {
              setRenaming(false);
              const t = e.target.value.trim();
              if (t && t !== list.title) onPatch({ title: t });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setRenaming(false);
            }}
            className="min-w-0 flex-1 rounded-sm border border-accent bg-panel px-2 py-1 font-display text-lg font-bold text-text outline-none"
          />
        ) : (
          <h2
            className="m-0 min-w-0 flex-1 truncate font-display text-lg font-bold"
            onDoubleClick={() => setRenaming(true)}
          >
            {list.title}
          </h2>
        )}
        <span
          className={cx(
            "rounded-full px-2 text-xs font-semibold tabular-nums",
            over ? "bg-st-open-bg text-st-open-fg" : "text-dim",
          )}
          title={over && list.wipLimit ? BRIOCHE.board.over(cards.length, list.wipLimit) : undefined}
        >
          {BRIOCHE.board.count(cards.length, list.wipLimit)}
        </span>
        <ListMenu
          list={list}
          first={first}
          last={last}
          onRename={() => setRenaming(true)}
          onLimit={(wipLimit) => onPatch({ wipLimit })}
          onMove={onMove}
          onArchive={() => onPatch({ archived: true })}
          following={props.following}
          onFollow={() => props.onFollow(!props.following)}
        />
      </header>
      <SortableContext items={cards.map((c) => cardKey(c.id))} strategy={verticalListSortingStrategy}>
        <ol className="m-0 grid min-h-14 flex-1 content-start gap-2 overflow-y-auto px-2 pb-1 pt-1">
          {cards.map((card) => (
            <CardTile key={card.id} card={card} labels={labels} members={members} now={now} onOpen={onOpen} />
          ))}
          {cards.length === 0 ? (
            <li className="grid min-h-14 list-none place-items-center rounded-[var(--r)] border border-dashed border-line text-xs text-dim">
              {BRIOCHE.board.emptyList}
            </li>
          ) : null}
        </ol>
      </SortableContext>
      <div className="p-2">
        <Composer
          label={BRIOCHE.board.addCard}
          placeholder={BRIOCHE.board.cardPlaceholder}
          max={200}
          templates={templates}
          onAdd={onAdd}
          name="card"
        />
      </div>
    </section>
  );
}
