/**
 * Purpose: a card's comments in its panel: a box to write one in Markdown (Ctrl or Cmd + Enter sends; "@CTO" mentions
 *          that partner), then the comments, newest first, each with who wrote it (Pretzel for a partner, when the
 *          agent did), when, whether it was edited, and its text rendered as the description's Markdown (as React text,
 *          so nothing in it becomes markup). The partner who wrote one may edit it in place or delete it.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import { useState } from "react";
import { MessageSquare } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SummaryView } from "../discord/summary-view";
import { actorName, Mark, roleOf, when } from "./bits";
import type { Run } from "./card-parts";
import { PARTS } from "./copy-parts";
import type { Card, Comment, Member } from "./types";

const T = PARTS.comments;
const box =
  "w-full resize-y rounded-[var(--r)] border border-field-line bg-panel px-3 py-2 text-sm leading-relaxed text-text outline-none focus:border-accent";

function Writer({ initial, label, onSend, onCancel }: {
  initial: string;
  label: string;
  onSend: (body: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    if ((await onSend(body)) && !onCancel) setText("");
    setBusy(false);
  };
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      <textarea
        rows={3}
        maxLength={10_000}
        value={text}
        aria-label={label}
        placeholder={T.placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
          if (e.key === "Escape" && onCancel) onCancel();
        }}
        className={box}
      />
      <div className="flex gap-2">
        <Button small disabled={busy || !text.trim()} onClick={() => void send()}>
          {busy ? T.sending : onCancel ? T.save : T.send}
        </Button>
        {onCancel ? (
          <Button variant="quiet" small onClick={onCancel}>
            {T.cancel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function One({ c, mine, members, run }: { c: Comment; mine: boolean; members: readonly Member[]; run: Run }) {
  const [editing, setEditing] = useState(false);
  const who = actorName(members, c.author);
  return (
    <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-3">
      <Mark label={roleOf(members, c.wallet)} size="md" />
      <div className="grid min-w-0 grid-cols-1 gap-1">
        <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-xs text-dim">
          <span className="font-semibold text-text">{who}</span>
          <span suppressHydrationWarning>{when(c.at)}</span>
          {c.editedAt !== null ? <span>({T.edited})</span> : null}
        </p>
        {editing ? (
          <Writer
            initial={c.body}
            label={T.edit}
            onSend={async (body) => {
              const ok = await run("PATCH", `comments/${c.id}`, { body });
              if (ok) setEditing(false);
              return ok;
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <div className="rounded-[var(--r)] border border-line px-3 py-2">
            <SummaryView markdown={c.body} />
          </div>
        )}
        {mine && !editing ? (
          <span className="flex gap-3 text-xs">
            <button type="button" onClick={() => setEditing(true)} className="text-muted underline-offset-2 hover:underline">
              {T.edit}
            </button>
            <button
              type="button"
              onClick={() => window.confirm(T.removeAsk) && void run("DELETE", `comments/${c.id}`)}
              className="text-muted underline-offset-2 hover:underline"
            >
              {T.remove}
            </button>
          </span>
        ) : null}
      </div>
    </li>
  );
}

export function Comments({ card, me, members, run }: { card: Card; me: string; members: readonly Member[]; run: Run }) {
  const newest = [...card.comments].reverse();
  return (
    <section className="grid min-w-0 grid-cols-1 gap-3">
      <h3 className="m-0 flex items-center gap-2 font-display text-lg font-bold">
        <MessageSquare className="size-4 text-dim" aria-hidden="true" />
        {T.heading}
      </h3>
      <Writer initial="" label={T.heading} onSend={(body) => run("POST", `cards/${card.id}/comments`, { body })} />
      {newest.length ? (
        <ul className="m-0 grid min-w-0 grid-cols-1 gap-4 p-0">
          {newest.map((c) => (
            <One key={c.id} c={c} mine={c.wallet === me} members={members} run={run} />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-dim">{T.none}</p>
      )}
    </section>
  );
}
