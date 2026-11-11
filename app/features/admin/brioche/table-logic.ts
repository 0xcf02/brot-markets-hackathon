/**
 * Purpose: the List view's sort (docs/technical/BRIOCHE.md, Q4): by number, title, list (in the board's order), labels,
 *          people (their roles), due date (no date last), done, or last change, either way; ties by number. Pure.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
import type { CardFront, Member } from "./types";

export const SORT_KEYS = ["number", "title", "list", "labels", "people", "due", "done", "updated"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type Sort = { key: SortKey; dir: 1 | -1 };

type Ctx = { listOrder: readonly string[]; members: readonly Member[]; labelNames: ReadonlyMap<string, string> };

const roleOf = (members: readonly Member[], wallet: string) => members.find((m) => m.wallet === wallet)?.role ?? wallet;

function valueOf(card: CardFront, key: SortKey, ctx: Ctx): number | string | null {
  switch (key) {
    case "number":
      return card.shortId;
    case "title":
      return card.title.toLocaleLowerCase();
    case "list":
      return ctx.listOrder.indexOf(card.listId);
    case "labels":
      return card.labels.map((l) => ctx.labelNames.get(l) ?? "").sort().join(" ") || null;
    case "people":
      return card.people.map((p) => roleOf(ctx.members, p)).sort().join(" ") || null;
    case "due":
      return card.dueAt;
    case "done":
      return card.doneAt === null ? 0 : 1;
    case "updated":
      return card.updatedAt;
  }
}

/** The cards sorted; an empty value (no date, no labels, no people) always goes last. */
export function sortCards(cards: readonly CardFront[], sort: Sort, ctx: Ctx): CardFront[] {
  return [...cards].sort((a, b) => {
    const x = valueOf(a, sort.key, ctx);
    const y = valueOf(b, sort.key, ctx);
    if (x === null || y === null) return x === y ? a.shortId - b.shortId : x === null ? 1 : -1;
    const c = typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
    return c === 0 ? a.shortId - b.shortId : c * sort.dir;
  });
}

/** A heading's click: the same key turns the direction, another key starts ascending (last change: newest first). */
export const nextSort = (sort: Sort, key: SortKey): Sort =>
  sort.key === key ? { key, dir: sort.dir === 1 ? -1 : 1 } : { key, dir: key === "updated" ? -1 : 1 };
