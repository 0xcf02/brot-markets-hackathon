/**
 * Purpose: a card's history in its panel, folded until asked for: every change the service recorded, newest first,
 *          as "who did what, when" (Pretzel for a partner, when the agent did). Open, it reads again on each live
 *          change of the card, so a comment or a move shows up in it at once.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import { useEffect, useState } from "react";
import { History as Clock } from "lucide-react";

import { api } from "./api";
import { actorName, when } from "./bits";
import { ACTIONS, PARTS } from "./copy-parts";
import type { Activity, Member } from "./types";

const T = PARTS.history;

export function History({ cardId, members, tick }: { cardId: string; members: readonly Member[]; tick: number }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let current = true;
    void api<{ activity: Activity[] }>("GET", `cards/${cardId}/activity`).then((r) => {
      if (!current) return;
      if (r.ok) setRows(r.data.activity);
      else setError(r.refusal.message);
    });
    return () => {
      current = false;
    };
  }, [open, cardId, tick]);

  return (
    <section className="grid min-w-0 grid-cols-1 gap-2 border-t border-line pt-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-fit items-center gap-2 text-sm font-semibold text-muted hover:text-text"
      >
        <Clock className="size-4" aria-hidden="true" />
        {open ? T.hide : T.show}
      </button>
      {open ? (
        error ? (
          <p className="m-0 text-sm text-error">{error}</p>
        ) : !rows ? (
          <p className="m-0 text-sm text-dim">…</p>
        ) : rows.length === 0 ? (
          <p className="m-0 text-sm text-dim">{T.none}</p>
        ) : (
          <ol className="m-0 grid min-w-0 grid-cols-1 gap-1.5 p-0">
            {rows.map((a) => (
              <li key={a.id} className="list-none text-xs text-muted">
                <span className="font-semibold text-text">{actorName(members, a.actor)}</span>{" "}
                {ACTIONS[a.action] ?? a.action}
                {typeof a.detail.name === "string" ? `: ${a.detail.name}` : ""}
                <span className="text-dim" suppressHydrationWarning>
                  {" "}
                  · {when(a.at)}
                </span>
              </li>
            ))}
          </ol>
        )
      ) : null}
    </section>
  );
}
