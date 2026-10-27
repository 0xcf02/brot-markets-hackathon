/**
 * Purpose: the team's schedule of house openings (Sprint 31, the house-opener module; spec 1.0 §5.3; flows §3.12: "on
 *          the team's schedule"): a JSON file the team keeps (the panel's house page, Sprint 33, will write it), checked
 *          whole by its schema: version 1 and up to 100 items, each a named, repeating opening (its kind, direction,
 *          feed, metric account, target and epoch, as `house_open_campaign` takes them; every `every_secs` from
 *          `start_at`, each open for `duration_secs`). `dueOf` says which period of each item is due now: the period's
 *          start, its number and its deadline (the period's start plus the duration), so a retry or a second run in the
 *          same period asks for the same campaign. The schedule never sets a price, a prize or an amount: a house
 *          opening is free (§5.3), and the program, not this file, decides what it accepts. Since Sprint 33 the schema
 *          lives in the SDK (`@brot/sdk/schemas`, house-schedule.ts), which the panel's house page checks too.
 * Version: 0.1.0 (Sprint 33: the schema from the SDK)
 * Sprint:  31 (keeper v5, the house opener); 33
 */
import { readFileSync } from "node:fs";
import type { Address } from "@solana/kit";
import { Direction, ReaderKind } from "@brot/sdk/read";
import { HouseScheduleSchema, type HouseItem, type HouseSchedule } from "@brot/sdk/schemas";

export { HouseScheduleSchema, type HouseItem, type HouseSchedule };

/** One due opening: the item, its period's number and the deadline every try in that period asks for. */
export type Due = {
  item: HouseItem;
  period: number;
  deadlineAt: bigint;
  kind: number;
  direction: number;
  feedId: Uint8Array;
  metricAccount: Address;
  target: bigint;
  epoch: bigint;
};

/** A schedule that does not parse, by its first problem; never its content. */
export class ScheduleRefused extends Error {
  override name = "ScheduleRefused";
}

export function parseSchedule(text: string): HouseSchedule {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ScheduleRefused("the house schedule is not JSON");
  }
  const parsed = HouseScheduleSchema.safeParse(json);
  if (!parsed.success)
    throw new ScheduleRefused(`the house schedule does not match its schema: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}

export const loadSchedule = (path: string) => parseSchedule(readFileSync(path, "utf8"));

const hexBytes = (hex: string) => new Uint8Array(hex.match(/../g)!.map((h) => Number.parseInt(h, 16)));

/** Each item's period due at `now` (none before its start). */
export function dueOf(schedule: HouseSchedule, now: bigint): Due[] {
  return schedule.items
    .filter((item) => now >= BigInt(item.start_at))
    .map((item) => {
      const period = Number((now - BigInt(item.start_at)) / BigInt(item.every_secs));
      const start = BigInt(item.start_at) + BigInt(period) * BigInt(item.every_secs);
      return {
        ...{ item, period, deadlineAt: start + BigInt(item.duration_secs) },
        ...{ kind: ReaderKind[item.kind as keyof typeof ReaderKind] as number },
        ...{ direction: Direction[item.direction as keyof typeof Direction] as number },
        ...{
          feedId: item.feed_id ? hexBytes(item.feed_id) : new Uint8Array(32),
          metricAccount: item.metric_account as Address,
        },
        ...{ target: BigInt(item.target), epoch: BigInt(item.epoch ?? "0") },
      };
    });
}
