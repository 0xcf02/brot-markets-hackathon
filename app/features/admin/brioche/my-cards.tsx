/**
 * Purpose: "My cards" (docs/technical/BRIOCHE.md §1.1, Q4): every card the partner is on, on every board, and the
 *          checklist items in his name, grouped Late, Today, This week, Later, No due date and Done in the last seven
 *          days (mine-logic.ts), each linking to its card on its board. Grouped in the browser, after it starts, so the
 *          days are the partner's own and not the server's; the mascot when nothing is in his name.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ListChecks } from "lucide-react";

import { Baked, Due, People } from "./bits";
import { BRIOCHE } from "./copy";
import { VIEWS_COPY } from "./copy-views";
import { dueState } from "./logic";
import { GROUPS, grouped } from "./mine-logic";
import type { Member, Mine } from "./types";

const M = VIEWS_COPY.mine;
const never = () => () => {};
const link = (boardId: string, cardId: string) => `/admin/brioche/b/${boardId}?card=${cardId}`;
const row = "flex min-h-11 items-center gap-3 rounded-sm px-3 py-2 hover:bg-row-hover";

export function MyCards({ mine, members }: { mine: Mine; members: Member[] }) {
  const started = useSyncExternalStore(never, () => true, () => false);
  const [now] = useState(() => Date.now());
  if (!started) return <p className="m-0 text-sm text-dim">{BRIOCHE.boards.loading}</p>;
  if (!mine.cards.length && !mine.items.length)
    return (
      <div className="flex items-center gap-4 rounded-[var(--r-lg)] border border-dashed border-line-strong px-4 py-3">
        <Baked pose="approve" width={96} />
        <p className="m-0 font-display text-xl font-bold">{M.empty}</p>
      </div>
    );
  const cards = grouped(mine.cards, now);
  const items = grouped(mine.items, now);
  return (
    <div className="space-y-6" data-testid="brioche-mine">
      {GROUPS.map((g) =>
        cards[g].length || items[g].length ? (
          <section key={g} aria-labelledby={`mine-${g}`}>
            <h2 id={`mine-${g}`} className="m-0 mb-1 flex items-baseline gap-2 font-display text-xl font-bold">
              {M.groups[g]}
              <span className="text-sm font-normal text-dim">{cards[g].length + items[g].length}</span>
            </h2>
            <ul className="m-0 grid gap-0.5 rounded-[var(--r-lg)] border border-line bg-panel p-1">
              {cards[g].map((c) => {
                const due = dueState(c, now);
                return (
                  <li key={c.id} className="list-none">
                    <Link href={link(c.boardId, c.id)} className={row} data-card-id={c.id}>
                      <span className="font-display text-sm font-bold text-dim">#{c.shortId}</span>
                      <span className="min-w-0 flex-1">
                        <span className={c.doneAt !== null ? "block truncate line-through" : "block truncate font-medium"}>{c.title}</span>
                        <span className="block truncate text-xs text-muted">{M.on(c.boardTitle, c.listTitle)}</span>
                      </span>
                      {due && c.dueAt !== null ? <Due dueAt={c.dueAt} state={due} /> : null}
                      <People wallets={c.people} members={members} />
                    </Link>
                  </li>
                );
              })}
              {items[g].map((i) => (
                <li key={i.id} className="list-none">
                  <Link href={link(i.boardId, i.cardId)} className={row}>
                    <ListChecks className="size-4 shrink-0 text-dim" aria-label={M.items} />
                    <span className="min-w-0 flex-1">
                      <span className={i.doneAt !== null ? "block truncate line-through" : "block truncate"}>{i.text}</span>
                      <span className="block truncate text-xs text-muted">{M.on(i.boardTitle, `#${i.cardShortId} ${i.cardTitle}`)}</span>
                    </span>
                    {i.dueAt !== null ? <Due dueAt={i.dueAt} state={dueState(i, now) ?? "later"} /> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
