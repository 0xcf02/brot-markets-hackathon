/**
 * Purpose: "My cards" grouped by due date (docs/technical/BRIOCHE.md §1.1, Q4): Late, Today, This week, Later, No due
 *          date, and Done (the service sends only those done in the last seven days); and a search hit's passage cut
 *          into plain and highlighted pieces from the service's marks. Pure, tested without a browser.
 * Version: 0.1.0
 * Sprint:  Brioche Q4, 2026-11-02
 */
export const GROUPS = ["late", "today", "week", "later", "none", "done"] as const;
export type Group = (typeof GROUPS)[number];

const DAY = 86_400_000;

export function groupOf(row: { dueAt: number | null; doneAt: number | null }, now: number): Group {
  if (row.doneAt !== null) return "done";
  if (row.dueAt === null) return "none";
  if (row.dueAt < now) return "late";
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = today.getTime();
  if (row.dueAt < start + DAY) return "today";
  return row.dueAt < start + 7 * DAY ? "week" : "later";
}

export function grouped<T extends { dueAt: number | null; doneAt: number | null }>(rows: readonly T[], now: number) {
  const out = Object.fromEntries(GROUPS.map((g) => [g, [] as T[]])) as Record<Group, T[]>;
  for (const r of rows) out[groupOf(r, now)].push(r);
  out.done.sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  return out;
}

export type Piece = { text: string; hit: boolean };

/** The snippet as pieces, the marks ([start, end) offsets, sorted, not overlapping) highlighted; bad marks ignored. */
export function pieces(snippet: string, marks: readonly [number, number][]): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const [s, e] of marks) {
    if (s < at || e <= s || e > snippet.length) continue;
    if (s > at) out.push({ text: snippet.slice(at, s), hit: false });
    out.push({ text: snippet.slice(s, e), hit: true });
    at = e;
  }
  if (at < snippet.length) out.push({ text: snippet.slice(at), hit: false });
  return out;
}
