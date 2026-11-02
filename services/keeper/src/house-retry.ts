/**
 * Purpose: which refusals of `house_open_campaign` the house opener tries again inside the same period, and when
 *          (Sprint 36 lane s36f1, the pre-beta pass's F2: a `SolUsdStale` right after a clock jump skipped that period's
 *          house campaign for good). A refusal is transient when the same instruction, rebuilt from a fresh read, can
 *          pass later without anyone changing the schedule: a price that is stale, too wide or not positive (SOL/USD or
 *          the campaign's own feed), a stake pool not yet updated this epoch, the config changed between the read and
 *          the send (the next try reads the new version), the pause (an incident is lifted), and a price target too
 *          close to or already past the current price (the price moves) [PROP]. Anything else (a switch or a house kind
 *          off, the schedule's window, a duplicate question, a bad account) is permanent and stays refused. The waits
 *          double from 30 s to at most 10 minutes, and after `MAX_TRIES` tries the period is refused. The id, persisted
 *          before the first send, is reused by every try, so the program refuses a second opening. Since the fix round
 *          (diff audit L-1, red team L2): a wait must also end inside the period, a wait longer than the longest (a wall
 *          clock that jumped back) is over, and a pending record whose period is no longer due is expired, to be
 *          refused and alerted (`house_open_failed`). Pure.
 * Version: 0.2.0 (the fix round: the period's end, the clamp, the expired records)
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { BROT_ERROR_CODES, type BrotErrorName } from "@brot/sdk/read";

import type { Due } from "./house-schedule";
import type { HouseRecord } from "./house-state";

/** The refusals that can pass later in the same period, by the program's error names (error.rs). */
export const TRANSIENT_REFUSALS: readonly BrotErrorName[] = [
  "SolUsdStale",
  "SolUsdConfidenceTooWide",
  "SolUsdPriceNonPositive",
  "PriceStale",
  "PriceConfidenceTooWide",
  "PriceNonPositive",
  "StakePoolNotUpdating",
  "CreationParamsChanged",
  "OpenWhilePaused",
  "TargetTooClose",
  "TargetAlreadyTouched",
];

const TRANSIENT = new Set<number>(TRANSIENT_REFUSALS.map((name) => BROT_ERROR_CODES[name]));

/** Whether a refusal with this custom error code may be tried again in the same period; an unknown code never is. */
export const transientRefusal = (code: number | null | undefined): boolean =>
  typeof code === "number" && TRANSIENT.has(code);

/** The first wait, the longest, and the most tries one period gets (the first send included). */
export const FIRST_WAIT_MS = 30_000;
export const LONGEST_WAIT_MS = 600_000;
export const MAX_TRIES = 8;

/** The wait after try number `tries` (1 for the first): 30 s, 1, 2, 4, 8 minutes, then 10 minutes each. */
export const waitAfter = (tries: number): number =>
  Math.min(FIRST_WAIT_MS * 2 ** Math.max(0, tries - 1), LONGEST_WAIT_MS);

/** The end of `due`'s period (its next period's start), in chain seconds: no try of the period goes past it. */
export const periodEnd = (due: Due): bigint =>
  BigInt(due.item.start_at) + BigInt(due.period + 1) * BigInt(due.item.every_secs);

/** Whether `rec`'s wait is still running at `wallMs`; a wait longer than the longest one (a clock moved back) is over. */
export const waiting = (rec: HouseRecord, wallMs: number): boolean =>
  typeof rec.retry_at === "number" && wallMs < rec.retry_at && rec.retry_at - wallMs <= LONGEST_WAIT_MS;

/** The pending records whose period is no longer due (a later period of the item is, or the item left the schedule). */
export function expiredOf(openings: readonly HouseRecord[], dues: readonly Due[]): HouseRecord[] {
  const current = new Map(dues.map((d) => [d.item.name, d.period]));
  return openings.filter((r) => r.status === "pending" && current.get(r.name) !== r.period);
}
