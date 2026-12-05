/**
 * Purpose: the team's schedule of house openings as a zod schema (Sprint 31's file, moved here in Sprint 33 so the
 *          keeper's house opener and the team panel's house page check one schema): version 1 and up to 100 items,
 *          each a named, repeating opening (its kind, direction, feed, metric account, target and epoch, as
 *          `house_open_campaign` takes them; every `every_secs` from `start_at`, each open for `duration_secs`), each
 *          name once. The schedule never sets a price, a prize or an amount: a house opening is free (spec §5.3).
 *          Sprint 45's fix round (P-1c): a price item on gold or a stock opens and ends inside its class's weekday window,
 *          at the same time every week (`every_secs` a whole number of weeks), on every cluster; US exchange holidays
 *          and early closes are dated, so the team panel checks those (app/features/admin/house/house-hours.ts) and
 *          the keeper must too (lane qs).
 * Version: 0.2.0 (Sprint 45's fix round: P-1c's weekday window for gold and stock items)
 * Sprint:  31 (keeper v5, the house opener); 33 (moved to the SDK); 45
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { Direction, ReaderKind, readsFeed } from "../read/constants";
import { feedHoursOf, insideWindow, windowOf } from "../read/feed-hours";

/** A week in seconds: a gold or stock item repeats on whole weeks, so each opening keeps its weekday and time. */
export const WEEK_SECS = 604_800;

/** Whether a price item on a windowed feed (either cluster's lists) opens and ends inside its weekday window, weekly. */
function keepsHours(i: {
  kind: string;
  feed_id?: string;
  start_at: number;
  every_secs: number;
  duration_secs: number;
}) {
  const hours = i.feed_id ? (feedHoursOf("devnet", i.feed_id) ?? feedHoursOf("mainnet", i.feed_id)) : null;
  const window = readsFeed(ReaderKind[i.kind as keyof typeof ReaderKind]) && hours ? windowOf(hours) : null;
  if (window === null) return true;
  const [opens, ends] = [BigInt(i.start_at), BigInt(i.start_at + i.duration_secs)];
  return i.every_secs % WEEK_SECS === 0 && insideWindow(window, opens) && insideWindow(window, ends);
}

const names = (e: Record<string, string | number>) =>
  Object.keys(e).filter((k) => Number.isNaN(Number(k))) as [string, ...string[]];

export const HouseItemSchema = z
  .object({
    name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "a short lowercase name"),
    kind: z.enum(names(ReaderKind)),
    direction: z.enum(names(Direction)),
    feed_id: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    metric_account: z.string().refine(isAddress, "a base58 address"),
    target: z.string().regex(/^-?\d{1,20}$/),
    epoch: z
      .string()
      .regex(/^\d{1,20}$/)
      .optional(),
    start_at: z.number().int().min(0),
    every_secs: z.number().int().min(60),
    duration_secs: z.number().int().min(1),
  })
  .strict()
  .refine(keepsHours, "a gold or stock item opens and ends inside its weekday hours, at the same time every week");

export const HouseScheduleSchema = z
  .object({ version: z.literal(1), items: z.array(HouseItemSchema).max(100) })
  .strict()
  .refine((s) => new Set(s.items.map((i) => i.name)).size === s.items.length, "each name once");

export type HouseItem = z.infer<typeof HouseItemSchema>;
export type HouseSchedule = z.infer<typeof HouseScheduleSchema>;
