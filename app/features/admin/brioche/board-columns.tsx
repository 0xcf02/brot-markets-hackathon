/**
 * Purpose: the Board view's columns (moved out of board-view.tsx in Q4): the lists side by side in one drag-and-drop
 *          space (use-board-dnd.ts) that scrolls sideways (one column at a time on a phone), a list composer at the
 *          end, and the card being dragged drawn above everything. Only the cards that pass the filters show; a drop
 *          still lands beside the card it was dropped on.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01 (in board-view.tsx); Q4, 2026-11-02
 */
"use client";

import { DndContext, DragOverlay } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext } from "@dnd-kit/sortable";

import { CardFace } from "./card-tile";
import { Column } from "./column";
import { Composer } from "./composer";
import { BRIOCHE } from "./copy";
import { moveListInOrder } from "./logic";
import type { Label, Member } from "./types";
import type { BoardState } from "./use-board";
import { listKey, useBoardDnd } from "./use-board-dnd";

type Props = {
  board: BoardState;
  members: Member[];
  labels: ReadonlyMap<string, Label>;
  now: number;
  shows: (cardId: string) => boolean;
  onOpen: (cardId: string) => void;
  onLanded: (listTitle: string) => void;
};

export function BoardColumns({ board, members, labels, now, shows, onOpen, onLanded }: Props) {
  const { order, cards, lists, view } = board;
  const dnd = useBoardDnd(board, (_card, listId) => onLanded(lists.get(listId)?.title ?? ""));

  const moveListBy = (listId: string, step: -1 | 1) => {
    const moved = moveListInOrder(order, listId, order.lists.indexOf(listId) + step);
    board.setOrder(moved.order);
    void board.moveList(listId, moved.afterId);
  };

  const dragged = dnd.active?.kind === "card" ? cards.get(dnd.active.id) : undefined;
  return (
    <DndContext
      sensors={dnd.sensors}
      collisionDetection={dnd.collision}
      accessibility={{ screenReaderInstructions: { draggable: BRIOCHE.board.keyboard } }}
      {...dnd.handlers}
    >
      {/* relative: the cards' sr-only text is absolute and must stay inside this scroll, or a phone's page widens */}
      <div className="relative flex h-[calc(100dvh-320px)] min-h-[420px] snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-3 sm:snap-none">
        <SortableContext items={order.lists.map(listKey)} strategy={horizontalListSortingStrategy}>
          {order.lists.map((id, i) => {
            const list = lists.get(id);
            if (!list) return null;
            const ids = (order.cards[id] ?? []).filter((c) => c === dnd.active?.id || shows(c));
            return (
              <Column
                key={id}
                list={list}
                cards={ids.flatMap((c) => cards.get(c) ?? [])}
                labels={labels}
                members={members}
                now={now}
                first={i === 0}
                last={i === order.lists.length - 1}
                onOpen={onOpen}
                templates={view.templates}
                onAdd={(title, template) => void board.createCard(id, title, template)}
                onPatch={(patch) => void board.patchList(id, patch)}
                onMove={(step) => moveListBy(id, step)}
                following={board.following.lists.includes(id)}
                onFollow={(follow) => void board.follow({ kind: "list", id, follow })}
              />
            );
          })}
        </SortableContext>
        <div className="w-[min(84vw,280px)] shrink-0 snap-start">
          <Composer
            label={BRIOCHE.board.addList}
            placeholder={BRIOCHE.board.listPlaceholder}
            max={60}
            onAdd={(t) => void board.createList(t)}
            wide
          />
        </div>
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" }}>
        {dragged ? (
          <div className="w-[min(78vw,284px)] cursor-grabbing">
            <CardFace card={dragged} labels={labels} members={members} now={now} lifted />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
