/**
 * Purpose: "Follow" in Brioche (docs/technical/BRIOCHE.md §1.1 and §2.1): the board's toggle in its header (a
 *          partner who wants to hear about everything follows the board), and a card's part of its side column:
 *          follow or unfollow the card, see that he already follows it through its list or board, and silence it
 *          (no notice about that card at all, in either channel) or hear about it again.
 * Version: 0.1.0
 * Sprint:  Brioche Q3, 2026-11-02
 */
"use client";

import { Bell, BellOff, BellRing } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { NOTICES } from "./copy-notices";
import { cardFollow } from "./notice-logic";
import type { FollowBody, Following } from "./notice-types";

const T = NOTICES.follow;

export function BoardFollow({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const Icon = on ? BellRing : Bell;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={cx(
        "inline-flex min-h-9 items-center gap-1.5 rounded-sm border px-2.5 text-xs font-semibold",
        on ? "border-transparent bg-pressed-bg text-pressed-fg" : "border-line text-muted hover:text-text",
      )}
      data-testid="brioche-follow-board"
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {on ? T.boardOn : T.board}
    </button>
  );
}

type CardProps = { cardId: string; listId: string; following: Following; onFollow: (body: FollowBody) => void };

export function CardFollow({ cardId, listId, following, onFollow }: CardProps) {
  const state = cardFollow(following, cardId, listId);
  const send = (b: Omit<FollowBody, "kind" | "id">) => onFollow({ kind: "card", id: cardId, ...b });
  if (state === "muted")
    return (
      <div className="grid min-w-0 grid-cols-1 gap-2" data-testid="brioche-follow-card">
        <p className="m-0 flex items-center gap-2 text-sm text-muted" role="status">
          <BellOff className="size-4" aria-hidden="true" />
          {T.muted}
        </p>
        <Button variant="secondary" onClick={() => send({ muted: false })}>
          {T.unmute}
        </Button>
      </div>
    );
  const own = state === "card";
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2" data-testid="brioche-follow-card">
      {state === "list" || state === "board" ? (
        <p className="m-0 text-xs text-dim">{state === "list" ? T.viaList : T.viaBoard}</p>
      ) : (
        <Button variant="secondary" aria-pressed={own} onClick={() => send({ follow: !own })}>
          {own ? <BellRing className="size-4" aria-hidden="true" /> : <Bell className="size-4" aria-hidden="true" />}
          {own ? T.cardOn : T.card}
        </Button>
      )}
      <Button variant="quiet" onClick={() => send({ muted: true })}>
        <BellOff className="size-4" aria-hidden="true" />
        {T.mute}
      </Button>
    </div>
  );
}
