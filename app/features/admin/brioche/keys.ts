/**
 * Purpose: the Brioche tab's keyboard shortcuts (docs/technical/BRIOCHE.md, Q4) as a pure map from a key press to an
 *          action: N new card, F filter, / search, E edit, M people, L labels, D date, Esc close, the arrows between
 *          cards, 1 to 3 the views and 4 "My cards", ? the list. Nothing while the person is typing in a field (Escape
 *          excepted) or holds Ctrl, Alt or the Command key, so the browser's own shortcuts stay theirs.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
export type KeyAction =
  | "new"
  | "filter"
  | "search"
  | "edit"
  | "people"
  | "labels"
  | "dates"
  | "close"
  | "help"
  | "mine"
  | { view: "board" | "list" | "calendar" }
  | { arrow: "up" | "down" | "left" | "right" };

export type Press = { key: string; ctrl: boolean; meta: boolean; alt: boolean; shift?: boolean; typing: boolean };

const LETTERS: Record<string, KeyAction> = {
  n: "new",
  f: "filter",
  e: "edit",
  m: "people",
  l: "labels",
  d: "dates",
  "/": "search",
  "?": "help",
  "4": "mine",
  "1": { view: "board" },
  "2": { view: "list" },
  "3": { view: "calendar" },
};
const ARROWS: Record<string, "up" | "down" | "left" | "right"> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

export function keyAction(p: Press): KeyAction | null {
  if (p.key === "Escape") return "close";
  if (p.typing || p.ctrl || p.meta || p.alt) return null;
  if (ARROWS[p.key]) return p.shift ? null : { arrow: ARROWS[p.key] };
  return LETTERS[p.key.length === 1 ? p.key.toLowerCase() : ""] ?? null;
}

/** Whether the element with focus takes typing: a field, a list box, or anything editable. */
export function isTyping(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["checkbox", "radio", "button", "submit"].includes((el as HTMLInputElement).type);
  return (el as HTMLElement).isContentEditable === true;
}

/** The card to move to from `at` (its list and place) across `columns` of card ids, or null at an edge. */
export function neighbour(columns: readonly string[][], at: string, dir: "up" | "down" | "left" | "right"): string | null {
  const col = columns.findIndex((c) => c.includes(at));
  if (col < 0) return columns.find((c) => c.length)?.[0] ?? null;
  const row = columns[col].indexOf(at);
  if (dir === "up") return columns[col][row - 1] ?? null;
  if (dir === "down") return columns[col][row + 1] ?? null;
  const step = dir === "left" ? -1 : 1;
  for (let c = col + step; c >= 0 && c < columns.length; c += step)
    if (columns[c].length) return columns[c][Math.min(row, columns[c].length - 1)];
  return null;
}
