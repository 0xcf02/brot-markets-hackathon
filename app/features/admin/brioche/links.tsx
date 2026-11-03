/**
 * Purpose: the cards an open card is linked with (on any board): each with its number, title, board and list, done or
 *          archived, opened by its own link, and unlinked; and a picker of this board's other cards to link one more.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import Link from "next/link";
import { Link2, X } from "lucide-react";

import { cx } from "@/components/ui/cx";
import type { Run } from "./card-parts";
import { PARTS } from "./copy-parts";
import type { Card, CardFront } from "./types";

const T = PARTS.links;

export function Links({ card, boardCards, run }: { card: Card; boardCards: readonly CardFront[]; run: Run }) {
  const linked = new Set(card.links.map((l) => l.id));
  const free = boardCards.filter((c) => c.id !== card.id && !linked.has(c.id) && !c.id.startsWith("new-"));
  return (
    <section className="grid min-w-0 grid-cols-1 gap-2">
      <h3 className="m-0 flex items-center gap-2 font-display text-lg font-bold">
        <Link2 className="size-4 text-dim" aria-hidden="true" />
        {T.heading}
      </h3>
      {card.links.length ? (
        <ul className="m-0 grid min-w-0 grid-cols-1 gap-1 p-0">
          {card.links.map((l) => (
            <li key={l.id} className="flex min-w-0 list-none items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-row-hover">
              <Link
                href={`/admin/brioche/c/${l.id}`}
                className={cx("flex min-w-0 flex-1 items-baseline gap-2 text-sm text-text", l.doneAt !== null && "line-through")}
              >
                <span className="shrink-0 font-display font-bold text-dim">#{l.shortId}</span>
                <span className="truncate">{l.title}</span>
                <span className="shrink-0 text-xs text-dim">
                  {l.boardTitle} · {l.listTitle}
                  {l.archived ? ` · ${T.archived}` : ""}
                </span>
              </Link>
              <button
                type="button"
                aria-label={T.remove}
                title={T.remove}
                onClick={() => void run("DELETE", `cards/${card.id}/links`, { to: l.id })}
                className="grid size-8 place-items-center rounded-sm text-dim hover:text-text"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-dim">{T.none}</p>
      )}
      {free.length ? (
        <select
          value=""
          aria-label={T.pick}
          onChange={(e) => e.target.value && void run("POST", `cards/${card.id}/links`, { to: e.target.value })}
          className="min-h-10 rounded-sm border border-field-line bg-panel px-2 text-sm text-muted"
        >
          <option value="">{T.pick}</option>
          {free.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.shortId} {c.title}
            </option>
          ))}
        </select>
      ) : null}
    </section>
  );
}
