/**
 * Purpose: a board's view and filters as the address carries them (docs/technical/BRIOCHE.md, Q4), so a link opens the
 *          same filtered view: `view` (board, list, calendar), `who` (roles, comma-separated), `label` (a label's id),
 *          `due` (late, today, week, none) and `q` (words in the title, or `#12`). Read from and written back to the
 *          query, the card being open (`card`) kept; and whether a card passes them. Pure, tested without a browser.
 * Version: 0.1.1
 * Sprint:  Brioche Q4, 2026-11-02
 */
import type { CardFront, Member } from "./types";

export const VIEWS = ["board", "list", "calendar"] as const;
export type ViewName = (typeof VIEWS)[number];
export const DUES = ["late", "today", "week", "none"] as const;
export type DueFilter = (typeof DUES)[number];
export type Filters = { who: string[]; label: string | null; due: DueFilter | null; q: string };
export const NO_FILTERS: Filters = { who: [], label: null, due: null, q: "" };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = 86_400_000;

export const viewOf = (params: URLSearchParams): ViewName => {
  const v = params.get("view");
  return VIEWS.includes(v as ViewName) ? (v as ViewName) : "board";
};

export function filtersOf(params: URLSearchParams): Filters {
  const who = (params.get("who") ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter((r) => r.length > 0 && r.length <= 40)
    .slice(0, 5);
  const label = params.get("label");
  const due = params.get("due");
  return {
    who: [...new Set(who)],
    label: label && ID.test(label) ? label : null,
    due: DUES.includes(due as DueFilter) ? (due as DueFilter) : null,
    q: (params.get("q") ?? "").trim().slice(0, 100),
  };
}

export const isFiltered = (f: Filters) => f.who.length > 0 || f.label !== null || f.due !== null || f.q.trim() !== "";

/** The query for this view and these filters, keeping `card` and dropping what is empty or the default. */
export function queryWith(current: URLSearchParams, view: ViewName, f: Filters): string {
  const q = new URLSearchParams();
  if (view !== "board") q.set("view", view);
  if (f.who.length) q.set("who", f.who.join(","));
  if (f.label) q.set("label", f.label);
  if (f.due) q.set("due", f.due);
  if (f.q) q.set("q", f.q);
  const card = current.get("card");
  if (card) q.set("card", card);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Lower case without accents, so "captacao" finds "Captação" here as in the service's search. */
export const folded = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Late: due and not done. Today: due today, done or not. Week: open and still ahead, within seven days. None: no date. */
export function dueMatches(card: Pick<CardFront, "dueAt" | "doneAt">, due: DueFilter, now: number): boolean {
  if (due === "none") return card.dueAt === null;
  if (card.dueAt === null) return false;
  const today = startOfDay(now);
  if (due === "late") return card.doneAt === null && card.dueAt < now;
  if (due === "today") return card.dueAt >= today && card.dueAt < today + DAY;
  return card.doneAt === null && card.dueAt >= now && card.dueAt < today + 7 * DAY;
}

/** Whether a card passes every filter: any of the people asked for, the label, the due state, and the words. */
export function passes(card: CardFront, f: Filters, members: readonly Member[], now: number): boolean {
  if (f.who.length) {
    const roles = new Set(f.who.map((r) => r.toLowerCase()));
    const wallets = members.filter((m) => roles.has(m.role.toLowerCase())).map((m) => m.wallet);
    if (!card.people.some((p) => wallets.includes(p))) return false;
  }
  if (f.label && !card.labels.includes(f.label)) return false;
  if (f.due && !dueMatches(card, f.due, now)) return false;
  const q = f.q.trim();
  if (q) {
    const number = /^#?(\d{1,9})$/.exec(q);
    if (number) return card.shortId === Number(number[1]);
    const title = folded(card.title);
    if (!folded(q).split(/\s+/).every((w) => title.includes(w))) return false;
  }
  return true;
}
