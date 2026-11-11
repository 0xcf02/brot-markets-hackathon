/**
 * Purpose: the notification center's pure logic, testable without a browser: the inbox's path for a filter and a
 *          page (50 at a time, older ones by `before`), the notices grouped by day (today, yesterday, then dates, in
 *          the browser's time zone), where a notice leads (its card, else its board, else from Q4 the link another service gave it), the bell's number, whether a
 *          pause never ends by itself, and how a partner follows a card (silenced, itself, its list, its board, or not).
 *          A link to the /dev0x panel opens the same page in the panel that shows it (the team's tabs on v5).
 * Version: 0.2.1 (the /dev0x panel's links kept inside the panel; 0.2.0, Q4)
 * Sprint:  Brioche Q3 (docs/technical/BRIOCHE.md §2), 2026-11-02; Q4, 2026-11-02; the team's tabs on v5, 2026-11-03
 */
import type { Following, Notice } from "./notice-types";

export type InboxFilter = { unread: boolean; kind: string | null };

export function inboxPath(filter: InboxFilter, before?: number): string {
  const q = new URLSearchParams();
  if (filter.unread) q.set("unread", "1");
  if (filter.kind) q.set("kind", filter.kind);
  if (before !== undefined) q.set("before", String(before));
  const s = q.toString();
  return s ? `notices?${s}` : "notices";
}

const dayOf = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export type Day = { key: number; label: "today" | "yesterday" | number; notices: Notice[] };

/** Newest first, as the service answers; each day once, in the order met. */
export function byDay(notices: readonly Notice[], now: number): Day[] {
  const today = dayOf(now);
  const yesterday = dayOf(today - 12 * 3_600_000);
  const days: Day[] = [];
  for (const n of notices) {
    const key = dayOf(n.updatedAt);
    let day = days.find((d) => d.key === key);
    if (!day) {
      day = { key, label: key === today ? "today" : key === yesterday ? "yesterday" : key, notices: [] };
      days.push(day);
    }
    day.notices.push(n);
  }
  return days;
}

const SITE = "https://brot.markets/";
/** The /dev0x panel's own pages: such a link opens the same page in whichever panel shows it (the router adds the
 *  base path), so a notice written before the team's tabs moved to v5 still leads into this panel. */
const DEV0X_PANEL = "https://brot.markets/dev0x/admin/";

/** The page a notice opens: its card's own link, else its board, else another service's link on the site, else nowhere. */
export const noticeHref = (n: Pick<Notice, "cardId" | "boardId" | "link">): string | null =>
  n.cardId
    ? `/admin/brioche/c/${n.cardId}`
    : n.boardId
      ? `/admin/brioche/b/${n.boardId}`
      : n.link && n.link.startsWith(DEV0X_PANEL)
        ? `/admin/${n.link.slice(DEV0X_PANEL.length)}`
        : n.link && n.link.startsWith(SITE)
          ? n.link
          : null;

export const bellCount = (n: number): string => (n > 99 ? "99+" : String(n));

/** The service keeps "until turned back on" as a date in 2100. */
export const pausedForGood = (until: number | null): boolean => until !== null && new Date(until).getUTCFullYear() >= 2100;

export type CardFollow = "muted" | "card" | "list" | "board" | "none";

export function cardFollow(f: Following, cardId: string, listId: string): CardFollow {
  if (f.muted.includes(cardId)) return "muted";
  if (f.cards.includes(cardId)) return "card";
  if (f.lists.includes(listId)) return "list";
  return f.board ? "board" : "none";
}

export const NO_FOLLOW: Following = { board: false, lists: [], cards: [], muted: [] };
