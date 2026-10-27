/**
 * Purpose: the team's schedule of house openings as a zod schema (Sprint 31's file, moved here in Sprint 33 so the
 *          keeper's house opener and the team panel's house page check one schema): version 1 and up to 100 items,
 *          each a named, repeating opening (its kind, direction, feed, metric account, target and epoch, as
 *          `house_open_campaign` takes them; every `every_secs` from `start_at`, each open for `duration_secs`), each
 *          name once. The schedule never sets a price, a prize or an amount: a house opening is free (spec §5.3).
 * Version: 0.1.0
 * Sprint:  31 (keeper v5, the house opener); 33 (moved to the SDK)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { Direction, ReaderKind } from "../read/constants";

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
  .strict();

export const HouseScheduleSchema = z
  .object({ version: z.literal(1), items: z.array(HouseItemSchema).max(100) })
  .strict()
  .refine((s) => new Set(s.items.map((i) => i.name)).size === s.items.length, "each name once");

export type HouseItem = z.infer<typeof HouseItemSchema>;
export type HouseSchedule = z.infer<typeof HouseScheduleSchema>;
