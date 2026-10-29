/**
 * Purpose: a house schedule of one hourly item and the campaign terms its due period asks for (Sprint 33's fix round
 *          2), shared by the chain watch's tests and house-expected's: the kind, direction, feed, metric account,
 *          target, epoch and deadline the house cycle sends, the opener as the creator, opened `ago` seconds before `now`.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round 2)
 */
import { Direction, Origin, ReaderKind, type Campaign } from "@brot/sdk/read";
import type { Address } from "@solana/kit";

import type { HouseSchedule } from "../../src/house-schedule";
import { KEY } from "./accounts";

/** One item, every hour from an hour before `now`, each period open a day. */
export const houseSchedule = (now: bigint): HouseSchedule => ({
  version: 1,
  items: [
    {
      ...{ name: "daily", kind: "PriceTouch", direction: "Above", metric_account: KEY(5), target: "1" },
      ...{ start_at: Number(now) - 3_600, every_secs: 3_600, duration_secs: 86_400 },
    },
  ],
});

/** The terms of the opening the schedule expects at `now - ago` (its period started at the item's start). */
export const houseFit = (now: bigint, opener: Address, ago = 30n): Partial<Campaign> => ({
  ...{ origin: Origin.House, opensAt: now - ago, creator: opener, kind: ReaderKind.PriceTouch },
  ...{ direction: Direction.Above, feedId: new Uint8Array(32), metricAccount: KEY(5), target: 1n, epoch: 0n },
  deadlineAt: now - 3_600n + 86_400n,
});
