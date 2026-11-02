/**
 * Purpose: the List view (docs/technical/BRIOCHE.md, Q4): the board's cards that pass the filters as a table (number,
 *          title, list, labels, people, due date, done, last change), sorted by a click on a heading (aria-sort says
 *          how), each row edited in place (list-row.tsx). It scrolls sideways on a phone.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { VIEWS_COPY } from "./copy-views";
import { ListRow } from "./list-row";
import { PALETTE } from "./palette";
import { nextSort, SORT_KEYS, type Sort, sortCards } from "./table-logic";
import type { CardFront, CardPatch, Label, List, Member } from "./types";

const L = VIEWS_COPY.list;

type Props = {
  cards: CardFront[];
  listOrder: string[];
  lists: ReadonlyMap<string, List>;
  labels: Label[];
  members: Member[];
  now: number;
  onOpen: (cardId: string) => void;
  onPatch: (card: CardFront, patch: CardPatch) => void;
  onMove: (card: CardFront, listId: string) => void;
};

export function ListView({ cards, listOrder, lists, labels, members, now, onOpen, onPatch, onMove }: Props) {
  const [sort, setSort] = useState<Sort>({ key: "number", dir: 1 });
  const labelMap = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);
  const rows = useMemo(() => {
    const labelNames = new Map(labels.map((l) => [l.id, l.name || PALETTE[l.color].name]));
    return sortCards(cards, sort, { listOrder, members, labelNames });
  }, [cards, sort, listOrder, members, labels]);
  const ordered = listOrder.flatMap((id) => lists.get(id) ?? []);
  return (
    <div className="overflow-x-auto rounded-[var(--r-lg)] border border-line" data-testid="brioche-list-view">
      <table className="w-full min-w-[900px] border-collapse text-sm">
        <caption className="sr-only">{L.caption}</caption>
        <thead className="bg-raised text-left text-xs uppercase tracking-wide text-dim">
          <tr>
            {SORT_KEYS.map((key) => {
              const on = sort.key === key;
              return (
                <th key={key} scope="col" aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className="px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => setSort(nextSort(sort, key))}
                    className={cx("inline-flex min-h-8 items-center gap-1 font-semibold", on ? "text-text" : "hover:text-text")}
                  >
                    {L[key]}
                    {on ? (
                      <ChevronDown className={cx("size-3.5", sort.dir === -1 && "rotate-180")} aria-label={sort.dir === 1 ? L.sortedUp : L.sortedDown} />
                    ) : null}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody data-card-column="list">
          {rows.map((card) => (
            <ListRow
              key={card.id}
              card={card}
              lists={ordered}
              labels={labelMap}
              members={members}
              now={now}
              onOpen={onOpen}
              onPatch={(patch) => onPatch(card, patch)}
              onMove={(listId) => onMove(card, listId)}
            />
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <p className="m-0 px-4 py-8 text-center text-sm text-dim">{L.none}</p> : null}
    </div>
  );
}
