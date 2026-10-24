/**
 * Purpose: how the Bot-Discord tab writes what the bot counted: a meeting's length ("1h 05m", "12m 30s"), a transcript
 *          line's offset from the meeting's start ("[07:42]", minutes past 59 when the meeting ran longer), a member by
 *          the name the bot knows or by its id, and a whole number with thousands separators. Pure.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import type { Person } from "./schemas";

const two = (n: number) => String(n).padStart(2, "0");

/** "45s", "12m 30s", "1h 05m". */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3_600) return `${Math.floor(s / 60)}m ${two(s % 60)}s`;
  return `${Math.floor(s / 3_600)}h ${two(Math.floor((s % 3_600) / 60))}m`;
}

/** "07:42" from the meeting's start; "75:10" past the hour. */
export function offset(atMs: number): string {
  const s = Math.max(0, Math.floor(atMs / 1_000));
  return `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** The member's display name, or their id when the bot does not know it. */
export const nameOf = (person: Person): string => person.name ?? `member ${person.id}`;

/** "1,284". */
export const whole = (n: number): string => n.toLocaleString("en-US");
