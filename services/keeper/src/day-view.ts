/**
 * Purpose: a chain view as the day's plain counts (Sprint 54, lane qs, the day's stage 1; design v2 R3): what the view shows is due before the next
 *          UTC midnight, by CHAIN time (the head batch's Clock): open campaigns whose deadline falls before it, the pool-price windows' tracks left, the
 *          armed Clock duties (counted by the duties, not the view), campaigns with joins to tally, and the campaigns finalized or whose review window
 *          ends before it. NOT here, because no view holds them (stage 2 writes each from its own state): the armed crossings, the records due today,
 *          the pots' finalization and last count, and the grant (all 0 in stage 1, so `resD` is under-stated by them). No call is made.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { Status } from "@brot/sdk/read";

import type { ChainView } from "./chain";
import { DAY_SECS } from "./day-props";
import { emptyView, type DayView } from "./day-reserve";
import { isPool } from "./pool-window";
import { finalized } from "./settle-plan";

/** The pool-price window's lead (cycle-tasks.ts: the gap cap's ceiling) and track cadence, in seconds. */
const [POOL_LEAD, POOL_TRACK_EVERY] = [600n, 600n];

export function dayViewOf(view: ChainView, o: { clockArmed: number }): DayView {
  const now = view.chain.unixTimestamp;
  const midnight = (now / BigInt(DAY_SECS) + 1n) * BigInt(DAY_SECS);
  const v = emptyView();
  let tracks = 0n;
  const paying: { entriesOpen: number }[] = [];
  const untallied: { entries: number; pages: number | null }[] = [];
  for (const { campaign: c } of view.campaigns) {
    if (c.status === Status.Open && c.deadlineAt < midnight) {
      v.openDueToday++;
      if (isPool(c)) {
        const from = c.entriesCloseAt - POOL_LEAD > now ? c.entriesCloseAt - POOL_LEAD : now;
        if (c.deadlineAt > from) tracks += (c.deadlineAt - from + POOL_TRACK_EVERY - 1n) / POOL_TRACK_EVERY;
      }
    }
    if (c.entriesUntallied > 0) untallied.push({ entries: Number(c.entriesUntallied), pages: null });
    if (finalized(c) || (c.status === Status.InReview && c.reviewEndsAt < midnight)) paying.push({ entriesOpen: Number(c.entriesOpen) });
  }
  return { ...v, poolTracksLeft: Number(tracks), clockArmed: o.clockArmed, untallied, paying };
}
