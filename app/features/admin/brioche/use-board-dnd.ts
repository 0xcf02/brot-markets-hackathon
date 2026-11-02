/**
 * Purpose: drag and drop on the board (@dnd-kit, pinned): cards between and within lists, and lists along the board,
 *          by mouse, by touch (a short press first, so a finger can still scroll the columns) and by keyboard (Space to
 *          lift, arrows to move, Space to drop, Escape to put back). Ids carry their kind ("card:", "list:"); a card over
 *          a list's column goes to its end. The order changes while dragging (optimistic); at the drop the service is
 *          told the neighbour the item now follows, and live reads wait until then. A dropped card that changed list is
 *          handed to `onLanded` (the mascot's moment in a list named Done).
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
"use client";

import { useCallback, useRef, useState } from "react";
import {
  closestCenter,
  closestCorners,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

import { listOfCard, moveInOrder, moveListInOrder } from "./logic";
import type { BoardState } from "./use-board";

export const cardKey = (id: string) => `card:${id}`;
export const listKey = (id: string) => `list:${id}`;
const parse = (key: unknown) => {
  const [kind, id] = String(key).split(/:(.*)/s);
  return { kind, id } as { kind: "card" | "list"; id: string };
};

export function useBoardDnd(board: BoardState, onLanded: (cardId: string, listId: string) => void) {
  const [active, setActive] = useState<{ kind: "card" | "list"; id: string } | null>(null);
  const start = useRef<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    // Space only: Enter opens a card (card-tile.tsx).
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    }),
  );

  // A list only meets lists; a card meets cards and columns, by their corners (what a kanban needs).
  const collision: CollisionDetection = useCallback(
    (args) => {
      const kind = parse(args.active.id).kind;
      const containers = args.droppableContainers.filter((c) => parse(c.id).kind === "list" || kind === "card");
      return kind === "list" ? closestCenter({ ...args, droppableContainers: containers }) : closestCorners(args);
    },
    [],
  );

  const onDragStart = (e: DragStartEvent) => {
    const a = parse(e.active.id);
    setActive(a);
    start.current = a.kind === "card" ? listOfCard(board.order, a.id) : null;
    board.setDragging(true);
  };

  /** A card crossing into another list moves there at once, so the column opens a place for it. */
  const onDragOver = (e: DragOverEvent) => {
    const a = parse(e.active.id);
    if (a.kind !== "card" || !e.over) return;
    const over = parse(e.over.id);
    const from = listOfCard(board.order, a.id);
    const to = over.kind === "list" ? over.id : listOfCard(board.order, over.id);
    if (!from || !to || from === to) return;
    const index = over.kind === "list" ? board.order.cards[to].length : board.order.cards[to].indexOf(over.id);
    board.setOrder(moveInOrder(board.order, a.id, to, index).order);
  };

  const onDragEnd = (e: DragEndEvent) => {
    const a = parse(e.active.id);
    setActive(null);
    const over = e.over ? parse(e.over.id) : null;
    if (a.kind === "list") {
      if (over && over.id !== a.id) {
        const index = board.order.lists.indexOf(over.kind === "list" ? over.id : (board.cards.get(over.id)?.listId ?? ""));
        if (index >= 0) {
          const moved = moveListInOrder(board.order, a.id, index);
          board.setOrder(moved.order);
          void board.moveList(a.id, moved.afterId);
        }
      }
      board.setDragging(false);
      return;
    }
    const list = listOfCard(board.order, a.id);
    if (list) {
      const ids = board.order.cards[list];
      const index = over && over.kind === "card" && over.id !== a.id ? ids.indexOf(over.id) : ids.indexOf(a.id);
      const moved = moveInOrder(board.order, a.id, list, index);
      board.setOrder(moved.order);
      if (moved.changed || start.current !== list) {
        void board.moveCard(a.id, list, moved.afterId);
        if (start.current !== list) onLanded(a.id, list);
      }
    }
    board.setDragging(false);
  };

  const onDragCancel = () => {
    setActive(null);
    board.setDragging(false);
    void board.reload();
  };

  return { sensors, collision, active, handlers: { onDragStart, onDragOver, onDragEnd, onDragCancel } };
}
