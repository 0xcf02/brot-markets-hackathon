/**
 * Purpose: an open card, as a large panel over the board (two columns on a desktop, the whole screen on a phone):
 *          the browser's modal <dialog> (focus kept inside, Escape closes), the card read in full, its title edited in
 *          place, its description (description.tsx) and its details (card-side.tsx). Every change goes through the
 *          board (use-board.ts). A change by someone else reads the card again, unless the person is writing: then a
 *          notice says so, and a text change that meets a newer version asks whether to keep theirs or this one.
 *          From Q2 its checklists, files, links, comments and history (card-parts.tsx) follow the description.
 *          From Q3 opening it marks its notices read, and its side column follows or silences it.
 * Version: 0.3.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02; Q3, 2026-11-02
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api } from "./api";
import { tellUnread } from "./bell";
import { actorName } from "./bits";
import { CardFollow } from "./follow-button";
import type { FollowBody, Following } from "./notice-types";
import { CardParts } from "./card-parts";
import { CardSide } from "./card-side";
import { BRIOCHE } from "./copy";
import { Description } from "./description";
import type { Card, CardFront, CardPatch, Label, Member } from "./types";
import type { PatchResult } from "./use-board";

type Props = {
  cardId: string;
  listTitle: string;
  members: readonly Member[];
  me: string;
  boardCards: readonly CardFront[];
  labels: Label[];
  /** Grows each time a live event names this card. */
  tick: number;
  patchCard: (card: Card, patch: CardPatch) => Promise<PatchResult>;
  onNameLabel: (label: Label, name: string) => void;
  onClose: () => void;
  following: Following;
  onFollow: (body: FollowBody) => void;
};

export function CardPanel(props: Props) {
  const { cardId, listTitle, members, me, boardCards, labels, tick, patchCard, onNameLabel, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [editing, setEditing] = useState(false);
  const [stale, setStale] = useState<{ current: Card; mine: CardPatch } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The live tick the card was last read at: a newer one reads it again, unless the person is writing.
  const [readAt, setReadAt] = useState<number | null>(null);
  const elsewhere = editing && readAt !== null && tick !== readAt;

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    // Opening a card reads its notices (Q3); the bell hears the new count.
    void api<{ unread: number }>("POST", `cards/${cardId}/read`).then((r) => r.ok && tellUnread(r.data.unread));
  }, [cardId]);
  useEffect(() => {
    if (tick === readAt || (editing && readAt !== null)) return;
    let current = true;
    void api<Card>("GET", `cards/${cardId}`).then((r) => {
      if (!current) return;
      if (r.ok) setCard(r.data);
      else setError(r.refusal.message);
      setReadAt(tick);
    });
    return () => {
      current = false;
    };
  }, [cardId, tick, readAt, editing]);

  const patch = async (p: CardPatch, on: Card | null = card) => {
    if (!on) return;
    setCard({ ...on, ...p } as Card);
    const r = await patchCard(on, p);
    if (r.ok) {
      setCard(r.card);
      setStale(null);
      if (p.archived) onClose();
    } else if (r.stale) {
      setCard(r.stale);
      setStale({ current: r.stale, mine: p });
    } else setError(r.message);
  };

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={card?.title ?? BRIOCHE.title}
      className="m-auto w-[min(980px,calc(100vw-32px))] max-h-[min(90vh,900px)] overflow-y-auto rounded-[var(--r-lg)] border border-line bg-panel p-0 text-text shadow-[var(--shadow-pop)] backdrop:bg-[var(--scrim)] max-sm:h-full max-sm:max-h-full max-sm:w-full max-sm:max-w-full max-sm:rounded-none"
      data-testid="brioche-card-panel"
    >
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-5 py-3">
        <span className="rounded-full bg-raised px-2 py-0.5 font-display text-sm font-bold text-dim">
          #{card?.shortId ?? "…"}
        </span>
        <span className="truncate text-sm text-muted">{listTitle}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="ml-auto grid size-9 place-items-center rounded-sm text-muted hover:text-text"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      {!card ? (
        <p className="m-0 px-5 py-10 text-center text-sm text-dim">{error ?? "…"}</p>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-6 px-5 py-5 md:grid-cols-[minmax(0,1fr)_280px]">
          <div className="grid min-w-0 grid-cols-1 content-start gap-5">
            <textarea
              key={`${card.id}-${card.version}`}
              defaultValue={card.title}
              maxLength={200}
              rows={2}
              aria-label="Title"
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.currentTarget.blur();
              }}
              onBlur={(e) => {
                const t = e.target.value.trim();
                if (t && t !== card.title) void patch({ title: t });
              }}
              className="w-full resize-none rounded-sm border border-transparent bg-transparent px-1 font-display text-3xl font-bold leading-tight text-text outline-none [field-sizing:content] hover:border-line focus:border-accent"
            />
            {stale ? (
              <div className="grid min-w-0 grid-cols-1 gap-2 rounded-[var(--r)] bg-notice-bg px-3 py-2.5 text-sm" role="alert">
                {BRIOCHE.card.stale}
                <span className="flex gap-2">
                  <Button
                    variant="secondary"
                    small
                    onClick={() => {
                      setStale(null);
                      setEditing(false);
                    }}
                  >
                    {BRIOCHE.card.theirs}
                  </Button>
                  <Button small onClick={() => void patch(stale.mine, stale.current)}>
                    {BRIOCHE.card.mine}
                  </Button>
                </span>
              </div>
            ) : elsewhere ? (
              <p className="m-0 rounded-[var(--r)] bg-notice-bg px-3 py-2 text-sm" role="status">
                {BRIOCHE.live.changed}
              </p>
            ) : null}
            <Description
              key={`${card.id}-${card.version}-${editing}`}
              value={card.description}
              editing={editing}
              onEdit={setEditing}
              onSave={async (text) => {
                await patch({ description: text });
                setEditing(false);
              }}
            />
            <p className="m-0 text-xs text-dim" suppressHydrationWarning>
              {BRIOCHE.card.created(
                actorName(members, card.createdBy),
                new Date(card.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
              )}
            </p>
            <CardParts card={card} me={me} members={members} boardCards={boardCards} tick={tick} onCard={setCard} />
          </div>
          <CardSide
            card={card}
            members={members}
            labels={labels}
            onPatch={(p) => void patch(p)}
            onNameLabel={onNameLabel}
            follow={
              <CardFollow cardId={card.id} listId={card.listId} following={props.following} onFollow={props.onFollow} />
            }
            onCopyLink={() => void navigator.clipboard?.writeText(`${location.origin}${location.pathname}?card=${card.id}`)}
          />
        </div>
      )}
    </dialog>
  );
}
