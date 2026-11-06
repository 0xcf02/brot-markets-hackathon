/**
 * Purpose: the build log's week as a zod schema (the public weekly card, asked by Lucas on 2026-11-06): its number and
 *          Monday, the five figures (bakers, campaigns, partner projects in talks and confirmed, the community by
 *          channel, bugs fixed) and the two short lists the card prints (releases and the main bugs fixed, one to
 *          three lines each). What the team types is checked here before it is stored; what the store reads back is
 *          checked again. Only totals and short public lines: never a wallet, a name or an email (the card is public).
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { z } from "zod";

/** The longest line the card has room for at its font size. */
export const LINE_MAX = 48;
export const LIST_MAX = 3;
const COUNT_MAX = 100_000_000;

const Count = z.number().int().min(0).max(COUNT_MAX);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const Line = z
  .string()
  .trim()
  .min(1, "an empty line")
  .max(LINE_MAX, `at most ${LINE_MAX} characters`)
  .refine((s) => !/[\u0000-\u001f]/.test(s), "no control characters");
const Lines = z.array(Line).min(1, "at least one line").max(LIST_MAX, `at most ${LIST_MAX} lines`);

export const WeekInput = z.object({
  week: z.number().int().min(1).max(999),
  /** The week's Monday, UTC. */
  starts: Day,
  bakers: Count,
  campaigns: Count,
  partners: z.object({ talking: Count, confirmed: Count }),
  community: z.object({ discord: Count, x: Count, waitlist: Count }),
  bugsFixed: Count,
  releases: Lines,
  bugs: Lines,
});

export type WeekInput = z.infer<typeof WeekInput>;

export const StoredWeek = WeekInput.extend({
  savedAt: z.string(),
  /** The partner's role (or a short address), never a name. */
  savedBy: z.string().max(64),
});

export type StoredWeek = z.infer<typeof StoredWeek>;

export const StoredLog = z.object({ version: z.literal(1), weeks: z.array(StoredWeek).max(1000) });

export type StoredLog = z.infer<typeof StoredLog>;

/** The Monday (UTC) of the week a moment falls in, as YYYY-MM-DD. */
export function mondayOf(ms: number): string {
  const d = new Date(ms);
  const back = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
  return monday.toISOString().slice(0, 10);
}
