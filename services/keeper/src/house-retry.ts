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
 *          before the first send, is reused by every try, so the program refuses a second opening. Pure.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { BROT_ERROR_CODES, type BrotErrorName } from "@brot/sdk/read";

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
