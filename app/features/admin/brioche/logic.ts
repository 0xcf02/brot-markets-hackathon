/**
 * Purpose: the board's pure logic, shared by the screens and tested without a browser: the columns in order (lists by
 *          position, each with its card ids), a card moved in that order (the optimistic move, and the neighbour the
 *          service needs as `afterId`), a card's due state (late, today, soon, done), a change applied locally, which
 *          fields of a change are text (a stale text edit asks the person; anything else is retried on the new version),
 *          and the short mark of a person (the role's letters, or "AI" for Pretzel).
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import type { BoardView, Card, CardFront, CardPatch } from "./types";

export type Order = { lists: string[]; cards: Record<string, string[]> };

const byPosition = (a: { position: string; id: string }, b: { position: string; id: string }) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : 1;

/** The lists and each list's cards, in the service's order. */
export function orderOf(view: BoardView): Order {
  const lists = [...view.lists].sort(byPosition).map((l) => l.id);
  const cards: Record<string, string[]> = Object.fromEntries(lists.map((id) => [id, [] as string[]]));
  for (const c of [...view.cards].sort(byPosition)) cards[c.listId]?.push(c.id);
  return { lists, cards };
}

export const listOfCard = (order: Order, cardId: string): string | null =>
  Object.keys(order.cards).find((l) => order.cards[l].includes(cardId)) ?? null;

/** The order with `cardId` at `index` of `toList` (clamped), and the card it now follows (null: first). */
export function moveInOrder(order: Order, cardId: string, toList: string, index: number) {
  const from = listOfCard(order, cardId);
  if (!from || !order.cards[toList]) return { order, afterId: null as string | null, changed: false };
  const cards = { ...order.cards, [from]: order.cards[from].filter((id) => id !== cardId) };
  const target = [...cards[toList]];
  const at = Math.max(0, Math.min(index, target.length));
  target.splice(at, 0, cardId);
  cards[toList] = target;
  const changed = from !== toList || order.cards[from].indexOf(cardId) !== at;
  return { order: { ...order, cards }, afterId: at > 0 ? target[at - 1] : null, changed };
}

/** The list order with `listId` at `index`, and the list it now follows (null: first). */
export function moveListInOrder(order: Order, listId: string, index: number) {
  const rest = order.lists.filter((id) => id !== listId);
  const at = Math.max(0, Math.min(index, rest.length));
  rest.splice(at, 0, listId);
  return { order: { ...order, lists: rest }, afterId: at > 0 ? rest[at - 1] : null };
}

export type DueState = "done" | "late" | "today" | "soon" | "later";
const HOUR = 3_600_000;

/** Late once due; today on the same local day; soon when due in the next 48 hours. */
export function dueState(card: Pick<CardFront, "dueAt" | "doneAt">, now: number): DueState | null {
  if (card.dueAt === null) return null;
  if (card.doneAt !== null) return "done";
  if (card.dueAt < now) return "late";
  if (new Date(card.dueAt).toDateString() === new Date(now).toDateString()) return "today";
  return card.dueAt - now <= 48 * HOUR ? "soon" : "later";
}

/** The card with a change applied, as the service will store it (done sets the time now). */
export function applyPatch<T extends CardFront | Card>(card: T, patch: CardPatch, now: number): T {
  const next = { ...card } as T & Partial<Card>;
  for (const key of ["title", "startAt", "dueAt", "people", "labels"] as const)
    if (patch[key] !== undefined) (next as Record<string, unknown>)[key] = patch[key];
  if (patch.description !== undefined) {
    next.description = patch.description;
    next.hasDescription = patch.description.trim().length > 0;
  }
  if (patch.done !== undefined) next.doneAt = patch.done ? (card.doneAt ?? now) : null;
  return next;
}

/** A change of text: when it meets a newer version, the person chooses; any other change is simply sent again. */
export const isTextPatch = (patch: CardPatch): boolean => patch.title !== undefined || patch.description !== undefined;

/** "CTO" → "CT", "Head Baker · CEO" → "HB"; Pretzel acting for a partner → "AI". */
export function markOf(actorOrRole: string): string {
  if (actorOrRole.startsWith("pretzel:")) return "AI";
  const words = actorOrRole.split(/[\s·&/()-]+/).filter(Boolean);
  const letters = words.length > 1 ? words.slice(0, 2).map((w) => w[0]) : [...(words[0] ?? "?").slice(0, 2)];
  return letters.join("").toUpperCase();
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A time as a datetime-local field shows it, in the browser's own time zone ("2026-11-10T15:00"); "" for none. */
export function toLocalInput(ms: number | null): string {
  if (ms === null) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local field's value back to milliseconds; null when empty or not a time. */
export function fromLocalInput(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** A set with one value added or taken out (people and labels are toggled on a card). */
export const toggled = (values: readonly string[], value: string): string[] =>
  values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
