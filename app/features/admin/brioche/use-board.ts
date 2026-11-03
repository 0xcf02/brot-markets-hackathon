/**
 * Purpose: one board in the browser: what it holds (the view and the order of its lists and cards), read again on
 *          every live change (held while a card is being dragged, then read once at the drop), and its writes, shown
 *          before the service answers (optimistic) and put right from the service's answer, or read again when one
 *          fails. A card's change that meets a newer version is sent again on that version, unless it changes text:
 *          then it comes back as `stale`, for the person to choose. A new card may start from a template (Q2).
 *          From Q3, what the partner follows on the board, and following, unfollowing and silencing.
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02
 */
"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import { api } from "./api";
import { applyPatch, isTextPatch, type Order, orderOf } from "./logic";
import { NO_FOLLOW } from "./notice-logic";
import type { FollowBody, Following } from "./notice-types";
import type { BoardView, Card, CardFront, CardPatch, List } from "./types";

export type PatchResult = { ok: true; card: Card } | { ok: false; stale?: Card; message: string };

export function useBoard(initial: BoardView) {
  const boardId = initial.board.id;
  const [view, setView] = useState(initial);
  const [order, setOrder] = useState<Order>(() => orderOf(initial));
  const [error, setError] = useState<string | null>(null);
  const dragging = useRef(false);
  const pending = useRef(false);

  const reload = useCallback(async () => {
    if (dragging.current) {
      pending.current = true;
      return;
    }
    const r = await api<BoardView>("GET", `boards/${boardId}`);
    if (!r.ok) return setError(r.refusal.message);
    setView(r.data);
    setOrder(orderOf(r.data));
  }, [boardId]);

  const failed = useCallback(
    (message: string) => {
      setError(message);
      void reload();
    },
    [reload],
  );

  const setDragging = useCallback(
    (on: boolean) => {
      dragging.current = on;
      if (!on && pending.current) {
        pending.current = false;
        void reload();
      }
    },
    [reload],
  );

  const putCard = useCallback((card: CardFront) => {
    setView((v) => {
      const known = v.cards.some((c) => c.id === card.id);
      return { ...v, cards: known ? v.cards.map((c) => (c.id === card.id ? { ...c, ...card } : c)) : [...v.cards, card] };
    });
  }, []);

  const dropCard = useCallback((cardId: string) => {
    setView((v) => ({ ...v, cards: v.cards.filter((c) => c.id !== cardId) }));
    setOrder((o) => ({
      ...o,
      cards: Object.fromEntries(Object.entries(o.cards).map(([list, ids]) => [list, ids.filter((id) => id !== cardId)])),
    }));
  }, []);

  /** The order is already where the drop left it; the service is told, and the card's list follows. */
  const moveCard = useCallback(
    async (cardId: string, listId: string, afterId: string | null) => {
      setView((v) => ({ ...v, cards: v.cards.map((c) => (c.id === cardId ? { ...c, listId } : c)) }));
      const r = await api<Card>("POST", `cards/${cardId}/move`, { listId, afterId });
      if (!r.ok) failed(r.refusal.message);
    },
    [failed],
  );

  const createCard = useCallback(
    async (listId: string, title: string, templateId?: string) => {
      const temp = `new-${Date.now()}`;
      const now = Date.now();
      const draft: CardFront = {
        id: temp, shortId: 0, boardId, listId, position: "", title, hasDescription: false, startAt: null,
        dueAt: null, doneAt: null, people: [], labels: [], createdBy: "", updatedBy: "", updatedAt: now, version: 1,
        isTemplate: false, cover: null, items: 0, itemsDone: 0, commentCount: 0, fileCount: 0,
      };
      setView((v) => ({ ...v, cards: [...v.cards, draft] }));
      setOrder((o) => ({ ...o, cards: { ...o.cards, [listId]: [...(o.cards[listId] ?? []), temp] } }));
      const r = await api<Card>("POST", `lists/${listId}/cards`, { title, templateId });
      if (!r.ok) return failed(r.refusal.message);
      setView((v) => ({ ...v, cards: v.cards.map((c) => (c.id === temp ? r.data : c)) }));
      setOrder((o) => ({ ...o, cards: { ...o.cards, [listId]: o.cards[listId].map((id) => (id === temp ? r.data.id : id)) } }));
    },
    [boardId, failed],
  );

  const patchCard = useCallback(
    async (card: CardFront, patch: CardPatch): Promise<PatchResult> => {
      putCard(applyPatch(card, patch, Date.now()));
      let r = await api<Card>("PATCH", `cards/${card.id}`, { version: card.version, ...patch });
      if (!r.ok && r.refusal.error === "stale" && r.refusal.current && !isTextPatch(patch))
        r = await api<Card>("PATCH", `cards/${card.id}`, { version: r.refusal.current.version, ...patch });
      if (r.ok) {
        if (patch.archived) dropCard(card.id);
        else putCard(r.data);
        return { ok: true, card: r.data };
      }
      if (r.refusal.error === "stale" && r.refusal.current) {
        putCard(r.refusal.current);
        return { ok: false, stale: r.refusal.current, message: r.refusal.message };
      }
      failed(r.refusal.message);
      return { ok: false, message: r.refusal.message };
    },
    [dropCard, failed, putCard],
  );

  const createList = useCallback(
    async (title: string) => {
      const r = await api<List>("POST", `boards/${boardId}/lists`, { title });
      if (!r.ok) return failed(r.refusal.message);
      setView((v) => ({ ...v, lists: [...v.lists, r.data] }));
      setOrder((o) => ({ lists: [...o.lists, r.data.id], cards: { ...o.cards, [r.data.id]: [] } }));
    },
    [boardId, failed],
  );

  const patchList = useCallback(
    async (listId: string, patch: { title?: string; wipLimit?: number | null; archived?: boolean }) => {
      setView((v) => ({ ...v, lists: v.lists.map((l) => (l.id === listId ? { ...l, ...patch } : l)) }));
      if (patch.archived) setOrder((o) => ({ ...o, lists: o.lists.filter((id) => id !== listId) }));
      const r = await api<List>("PATCH", `lists/${listId}`, patch);
      if (!r.ok) failed(r.refusal.message);
    },
    [failed],
  );

  const moveList = useCallback(
    async (listId: string, afterId: string | null) => {
      const r = await api<List>("POST", `lists/${listId}/move`, { afterId });
      if (!r.ok) failed(r.refusal.message);
    },
    [failed],
  );

  /** Follows, unfollows or silences a board, list or card (Q3); the service answers what is now followed. */
  const follow = useCallback(async (body: FollowBody) => {
    const r = await api<{ following: Following }>("POST", "follows", body);
    if (!r.ok) return setError(r.refusal.message);
    setView((v) => ({ ...v, following: r.data.following }));
  }, []);

  const cards = useMemo(() => new Map(view.cards.map((c) => [c.id, c])), [view.cards]);
  const lists = useMemo(() => new Map(view.lists.map((l) => [l.id, l])), [view.lists]);
  return {
    view, order, setOrder, cards, lists, error, clearError: () => setError(null), reload, setDragging,
    moveCard, createCard, patchCard, createList, patchList, moveList, follow,
    following: view.following ?? NO_FOLLOW,
  };
}

export type BoardState = ReturnType<typeof useBoard>;
