/**
 * Purpose: one board on screen: its header (back to the boards, its title and band colour, its menu: board-menu.tsx,
 *          the live state), its lists
 *          side by side in one drag-and-drop space (use-board-dnd.ts) that scrolls sideways (one column at a time on a
 *          phone), a list composer at the end, the card being dragged drawn above everything, the open card's panel
 *          (its id kept in the address, `?card=<id>`, so a link opens it), the mascot when the board has no card yet,
 *          and the mascot's moments (baked-moments.tsx). Live changes read the board again (use-live.ts). From Q2,
 *          the board's archive (board-archive.tsx) and its templates in each list's composer. From Q3 the header is
 *          board-header.tsx, and following the board, a list or a card goes through the board (use-board.ts).
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02
 */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { DndContext, DragOverlay } from "@dnd-kit/core";
import { horizontalListSortingStrategy, SortableContext } from "@dnd-kit/sortable";

import { Notice } from "@/components/ui/notice";
import { api } from "./api";
import { useBakedMoments } from "./baked-moments";
import { Baked } from "./bits";
import { BoardHeader } from "./board-header";
import { CardPanel } from "./card-panel";
import { CardFace } from "./card-tile";
import { Column } from "./column";
import { Composer } from "./composer";
import { BRIOCHE } from "./copy";
import { moveListInOrder } from "./logic";
import type { Board, BoardView as View, Color, Label, LiveEvent, Member } from "./types";
import { useBoard } from "./use-board";
import { listKey, useBoardDnd } from "./use-board-dnd";
import { useLive } from "./use-live";

type Props = { initial: View; members: Member[]; openCard: string | null; me: string };

export function BoardView({ initial, members, openCard, me }: Props) {
  const board = useBoard(initial);
  const { view, order, cards, lists, reload } = board;
  const [open, setOpen] = useState<string | null>(openCard);
  const [ticks, setTicks] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());
  const baked = useBakedMoments();
  const dnd = useBoardDnd(board, (_card, listId) => baked.landed(lists.get(listId)?.title ?? ""));
  const labels = useMemo(() => new Map(view.labels.map((l) => [l.id, l])), [view.labels]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const onLive = useCallback(
    (e: LiveEvent) => {
      void reload();
      if (e.kind === "card") setTicks((t) => ({ ...t, [e.id]: (t[e.id] ?? 0) + 1 }));
    },
    [reload],
  );
  const live = useLive(view.board.id, onLive);

  const show = (id: string | null) => {
    setOpen(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("card", id);
    else url.searchParams.delete("card");
    window.history.replaceState(null, "", url);
  };

  const router = useRouter();
  const patchBoard = async (patch: { title?: string; color?: Color; archived?: boolean }) => {
    const r = await api<Board>("PATCH", `boards/${view.board.id}`, patch);
    if (!r.ok) return r.refusal.message;
    if (patch.archived) router.push("/admin/brioche");
    else void reload();
    return null;
  };

  const nameLabel = async (label: Label, name: string) => {
    const r = await api<Label>("PATCH", `labels/${label.id}`, { name });
    if (r.ok) void reload();
  };

  const moveListBy = (listId: string, step: -1 | 1) => {
    const moved = moveListInOrder(order, listId, order.lists.indexOf(listId) + step);
    board.setOrder(moved.order);
    void board.moveList(listId, moved.afterId);
  };

  const dragged = dnd.active?.kind === "card" ? cards.get(dnd.active.id) : undefined;
  const openList = open ? lists.get(cards.get(open)?.listId ?? "") : undefined;

  return (
    <div className="min-w-0 space-y-4" data-testid="brioche-board">
      <BoardHeader
        board={view.board}
        live={live}
        following={board.following.board}
        onFollow={() => void board.follow({ kind: "board", id: view.board.id, follow: !board.following.board })}
        onPatch={patchBoard}
        onRestored={() => void reload()}
      />
      {board.error ? (
        <Notice tone="warn" onClose={board.clearError}>
          {board.error}
        </Notice>
      ) : null}
      {view.cards.length === 0 ? (
        <div className="flex items-center gap-4 rounded-[var(--r-lg)] border border-dashed border-line-strong px-4 py-3">
          <Baked pose="point" width={96} />
          <div>
            <p className="m-0 font-display text-xl font-bold">{BRIOCHE.board.emptyBoard}</p>
            <p className="m-0 text-sm text-muted">{BRIOCHE.board.emptyBoardText}</p>
          </div>
        </div>
      ) : null}
      <DndContext
        sensors={dnd.sensors}
        collisionDetection={dnd.collision}
        accessibility={{ screenReaderInstructions: { draggable: BRIOCHE.board.keyboard } }}
        {...dnd.handlers}
      >
        {/* relative: the cards' sr-only text is absolute and must stay inside this scroll, or a phone's page widens */}
        <div className="relative flex h-[calc(100dvh-260px)] min-h-[420px] snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-3 sm:snap-none">
          <SortableContext items={order.lists.map(listKey)} strategy={horizontalListSortingStrategy}>
            {order.lists.map((id, i) => {
              const list = lists.get(id);
              if (!list) return null;
              const ids = order.cards[id] ?? [];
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
                  onOpen={show}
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
      {open && cards.has(open) ? (
        <CardPanel
          key={open}
          cardId={open}
          listTitle={openList?.title ?? ""}
          members={members}
          me={me}
          boardCards={view.cards}
          labels={view.labels}
          tick={ticks[open] ?? 0}
          patchCard={board.patchCard}
          following={board.following}
          onFollow={(body) => void board.follow(body)}
          onNameLabel={(l, n) => void nameLabel(l, n)}
          onClose={() => show(null)}
        />
      ) : null}
      {baked.node}
    </div>
  );
}
