/**
 * Purpose: what an open card holds below its description (BRIOCHE.md §1.1): its checklists, its files (the images as
 *          a gallery), the cards it is linked with, its comments and its history. Every change goes to the service and
 *          the card comes back whole, which replaces the one on screen; a refusal is said above the parts. The board's
 *          other open pages hear of it through the live stream, as for any change.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import { useState } from "react";

import { Notice } from "@/components/ui/notice";
import { api, type Method } from "./api";
import { Checklists } from "./checklists";
import { Comments } from "./comments";
import { Files } from "./files";
import { History } from "./history";
import { Links } from "./links";
import type { Card, CardFront, Member } from "./types";

/** A change to a card's part: true when the service took it (the card on screen is then the one it answered). */
export type Run = (method: Method, path: string, body?: unknown) => Promise<boolean>;

type Props = {
  card: Card;
  /** The signed-in partner, who may edit and delete his own comments. */
  me: string;
  members: readonly Member[];
  boardCards: readonly CardFront[];
  tick: number;
  onCard: (card: Card) => void;
};

export function CardParts({ card, me, members, boardCards, tick, onCard }: Props) {
  const [error, setError] = useState<string | null>(null);
  const run: Run = async (method, path, body) => {
    const r = await api<Card>(method, path, body);
    if (!r.ok) {
      setError(r.refusal.message);
      return false;
    }
    setError(null);
    onCard(r.data);
    return true;
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-6">
      {error ? (
        <Notice tone="danger" onClose={() => setError(null)}>
          {error}
        </Notice>
      ) : null}
      <Checklists card={card} members={members} run={run} />
      <Files card={card} onCard={onCard} onError={setError} run={run} />
      <Links card={card} boardCards={boardCards} run={run} />
      <Comments card={card} me={me} members={members} run={run} />
      <History cardId={card.id} members={members} tick={tick} />
    </div>
  );
}
