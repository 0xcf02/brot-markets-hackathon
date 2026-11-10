/**
 * Purpose: a card's checklists in its panel: each with its name (renamed in place), a bar of how much is done, its
 *          items in order (ticked, their text edited in place, the partner each is for and a date of its own, deleted),
 *          an item added at the end (Enter keeps the field open for the next), and a new checklist at the end.
 * Version: 0.1.0
 * Sprint:  Brioche Q2, 2026-11-02
 */
"use client";

import { CheckSquare, Trash2, X } from "lucide-react";

import { cx } from "@/components/ui/cx";
import type { Run } from "./card-parts";
import { Composer } from "./composer";
import { PARTS } from "./copy-parts";
import { fromLocalInput, toLocalInput } from "./logic";
import type { Card, Item, Member } from "./types";

const T = PARTS.checklists;
const inline =
  "min-w-0 rounded-sm border border-transparent bg-transparent px-1 text-text outline-none hover:border-line focus:border-accent";

function ItemRow({ item, members, run }: { item: Item; members: readonly Member[]; run: Run }) {
  const done = item.doneAt !== null;
  return (
    <li className="group flex min-w-0 flex-wrap items-center gap-2 rounded-sm px-1 py-1 hover:bg-row-hover">
      <input
        type="checkbox"
        checked={done}
        onChange={() => void run("PATCH", `items/${item.id}`, { done: !done })}
        aria-label={item.text}
        className="size-4 shrink-0 accent-[var(--accent)]"
      />
      <input
        key={item.text}
        defaultValue={item.text}
        maxLength={300}
        aria-label={item.text}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const t = e.target.value.trim();
          if (t && t !== item.text) void run("PATCH", `items/${item.id}`, { text: t });
        }}
        className={cx(inline, "min-w-40 flex-1 py-0.5 text-sm", done && "text-dim line-through")}
      />
      <select
        value={item.wallet ?? ""}
        aria-label={T.for}
        onChange={(e) => void run("PATCH", `items/${item.id}`, { wallet: e.target.value || null })}
        className="min-h-8 rounded-sm border border-line bg-panel px-1.5 text-xs text-muted"
      >
        <option value="">{T.nobody}</option>
        {members.map((m) => (
          <option key={m.wallet} value={m.wallet}>
            {m.role}
          </option>
        ))}
      </select>
      <input
        type="datetime-local"
        value={toLocalInput(item.dueAt)}
        aria-label={T.due}
        onChange={(e) => void run("PATCH", `items/${item.id}`, { dueAt: fromLocalInput(e.target.value) })}
        className="min-h-8 rounded-sm border border-line bg-panel px-1.5 text-xs text-muted [color-scheme:inherit]"
      />
      <button
        type="button"
        onClick={() => void run("DELETE", `items/${item.id}`)}
        aria-label={T.removeItem}
        className="grid size-8 place-items-center rounded-sm text-dim opacity-60 hover:text-text group-hover:opacity-100"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

export function Checklists({ card, members, run }: { card: Card; members: readonly Member[]; run: Run }) {
  return (
    <section className="grid min-w-0 grid-cols-1 gap-4">
      {card.checklists.map((k) => {
        const done = k.items.filter((i) => i.doneAt !== null).length;
        const share = k.items.length ? Math.round((done / k.items.length) * 100) : 0;
        return (
          <div key={k.id} className="grid min-w-0 grid-cols-1 gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <CheckSquare className="size-4 shrink-0 text-dim" aria-hidden="true" />
              <input
                key={k.title}
                defaultValue={k.title}
                maxLength={80}
                aria-label={T.heading}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={(e) => {
                  const t = e.target.value.trim();
                  if (t && t !== k.title) void run("PATCH", `checklists/${k.id}`, { title: t });
                }}
                className={cx(inline, "flex-1 font-display text-lg font-bold")}
              />
              <button
                type="button"
                onClick={() => void run("DELETE", `checklists/${k.id}`)}
                aria-label={T.remove}
                title={T.remove}
                className="grid size-8 place-items-center rounded-sm text-dim hover:text-text"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </div>
            {k.items.length ? (
              <div className="flex items-center gap-2 text-xs text-dim">
                <span className="w-24 shrink-0">{T.progress(done, k.items.length)}</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                  <span
                    className={cx("block h-full rounded-full", share === 100 ? "bg-yes-fg" : "bg-accent")}
                    style={{ width: `${share}%` }}
                  />
                </span>
              </div>
            ) : null}
            <ul className="m-0 grid min-w-0 grid-cols-1 gap-0.5 p-0">
              {k.items.map((i) => (
                <ItemRow key={i.id} item={i} members={members} run={run} />
              ))}
            </ul>
            <Composer
              label={T.addItem}
              placeholder={T.itemPlaceholder}
              max={300}
              onAdd={(text) => void run("POST", `checklists/${k.id}/items`, { text })}
            />
          </div>
        );
      })}
      <Composer
        label={T.add}
        placeholder={T.titlePlaceholder}
        max={80}
        onAdd={(title) => void run("POST", `cards/${card.id}/checklists`, { title })}
      />
    </section>
  );
}
