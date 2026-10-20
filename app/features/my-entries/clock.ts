/**
 * Purpose: the countdown a live campaign shows in "My campaigns": the next moment it waits for, by chain time (A-7):
 *          its entries closing while they are taken, then its deadline, and the end of the review while in review.
 *          None once that moment has passed (the state chip says what comes next) or while a result is contested.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import type { Campaign } from "@brot/sdk/read";

import type { ChipState } from "../campaign-page/format";

export type Clock = { kind: "entries" | "deadline" | "review"; left: bigint };

type Moments = Pick<Campaign, "entriesCloseAt" | "deadlineAt" | "reviewEndsAt">;

/** The next moment ahead of `now` (Unix seconds, chain time) for a campaign in `state`, with the seconds left. */
export function clockOf(c: Moments, state: ChipState, now: bigint): Clock | null {
  const ahead = (kind: Clock["kind"], at: bigint): Clock | null => (at > now ? { kind, left: at - now } : null);
  if (state === "open") return ahead("entries", c.entriesCloseAt) ?? ahead("deadline", c.deadlineAt);
  if (state === "closed") return ahead("deadline", c.deadlineAt);
  if (state === "in_review") return ahead("review", c.reviewEndsAt);
  return null;
}
