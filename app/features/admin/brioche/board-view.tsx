/**
 * Purpose: one board on screen: its header (board-header.tsx), from Q4 its view tabs (view-tabs.tsx) and filter bar
 *          (filter-bar.tsx), then the chosen view: the columns (board-columns.tsx), the table (list-view.tsx) or the
 *          calendar (calendar-view.tsx), all showing only the cards that pass the filters; the open card's panel (its id
 *          kept in the address, `?card=<id>`, so a link opens it), the mascot when the board has no card yet, and the
 *          mascot's moments (baked-moments.tsx). The view and the filters live in the address too (filters.ts), and the
 *          board's keys are use-board-keys.ts. Live changes read the board again (use-live.ts).
 * Version: 0.4.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02; Q4, 2026-11-02
 */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Notice } from "@/components/ui/notice";
import { api } from "./api";
import { useBakedMoments } from "./baked-moments";
import { Baked } from "./bits";
import { BoardColumns } from "./board-columns";
import { BoardHeader } from "./board-header";
import { CalendarView } from "./calendar-view";
import { CardPanel } from "./card-panel";
import { BRIOCHE } from "./copy";
import { FilterBar } from "./filter-bar";
import { type Filters, filtersOf, passes, queryWith, type ViewName, viewOf } from "./filters";
import { ListView } from "./list-view";
import { moveInOrder } from "./logic";
import type { Board, BoardView as View, CardFront, CardPatch, Color, Label, LiveEvent, Member } from "./types";
import { useBoard } from "./use-board";
import { useBoardKeys } from "./use-board-keys";
import { useLive } from "./use-live";
import { ViewTabs } from "./view-tabs";

type Props = { initial: View; members: Member[]; openCard: string | null; me: string; query: string };

const writeUrl = (change: (url: URL) => void) => {
  const url = new URL(window.location.href);
  change(url);
  window.history.replaceState(null, "", url);
};

export function BoardView({ initial, members, openCard, me, query }: Props) {
  const board = useBoard(initial);
  const { view, order, cards, lists, reload } = board;
  const [open, setOpen] = useState<string | null>(openCard);
  const [mode, setMode] = useState<ViewName>(() => viewOf(new URLSearchParams(query)));
  const [filters, setFilters] = useState<Filters>(() => filtersOf(new URLSearchParams(query)));
  const [ticks, setTicks] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());
  const baked = useBakedMoments();
  const labels = useMemo(() => new Map(view.labels.map((l) => [l.id, l])), [view.labels]);
  const shown = useMemo(() => view.cards.filter((c) => passes(c, filters, members, now)), [view.cards, filters, members, now]);
  const shownIds = useMemo(() => new Set(shown.map((c) => c.id)), [shown]);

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
    writeUrl((url) => (id ? url.searchParams.set("card", id) : url.searchParams.delete("card")));
  };
  const choose = (next: ViewName, f: Filters = filters) => {
    setMode(next);
    setFilters(f);
    writeUrl((url) => {
      url.search = queryWith(url.searchParams, next, f);
    });
  };
  useBoardKeys({ view: mode, choose, show });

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

  const patch = (card: CardFront, p: CardPatch) => void board.patchCard(card, p);
  const moveTo = (card: CardFront, listId: string) => {
    const moved = moveInOrder(order, card.id, listId, order.cards[listId]?.length ?? 0);
    if (!moved.changed) return;
    board.setOrder(moved.order);
    void board.moveCard(card.id, listId, moved.afterId);
    baked.landed(lists.get(listId)?.title ?? "");
  };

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
      <ViewTabs view={mode} onView={(v) => choose(v)} />
      <FilterBar
        filters={filters}
        onChange={(f) => choose(mode, f)}
        members={members}
        labels={view.labels}
        shown={shown.length}
        all={view.cards.length}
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
      {mode === "board" ? (
        <BoardColumns
          board={board}
          members={members}
          labels={labels}
          now={now}
          shows={(id) => shownIds.has(id)}
          onOpen={show}
          onLanded={baked.landed}
        />
      ) : mode === "list" ? (
        <ListView
          cards={shown}
          listOrder={order.lists}
          lists={lists}
          labels={view.labels}
          members={members}
          now={now}
          onOpen={show}
          onPatch={patch}
          onMove={moveTo}
        />
      ) : (
        <CalendarView cards={shown} labels={labels} members={members} now={now} onOpen={show} onPatch={patch} />
      )}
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
