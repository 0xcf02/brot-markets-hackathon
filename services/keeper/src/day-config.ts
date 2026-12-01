/**
 * Purpose: the keeper's day settings from the environment (Sprint 54, lane qs, the day's stage 1; design v2 section 0 and L4). `KEEPER_DAY_CALLS` is `A`,
 *          the day's allowance in calls, the ONE setting the arithmetic is written in: no default in code. `KEEPER_DAY_STATE` is the day file's path,
 *          defaulting to `${KEEPER_RACE_STATE}.day`; with neither the count lives in memory (the word `no_state`). **Unset never stops the keeper**: it
 *          starts, the day says `no_allowance` / `no_state`, and nothing is shut (in stage 1 nothing is shut in any case). A NEW setting out of reason is
 *          refused (not a whole number, under `GUARD` + `DUTY_CALLS` + `TX_MAX` = 1,867, over 1,000,000). The old `KEEPER_DAILY_CALLS` (call-budget.ts,
 *          which still gates until stage 2) is read as `A` with a warning for one release, and never refused here: it already runs.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { MIN_ALLOWANCE } from "./day-props";

export const MAX_ALLOWANCE = 1_000_000;
export type DayConfig = { allowance: number | null; statePath: string | null; warnings: string[] };

export function dayConfigFromEnv(env: Record<string, string | undefined> = process.env): DayConfig {
  const warnings: string[] = [];
  const raw = (env.KEEPER_DAY_CALLS ?? "").trim();
  const old = (env.KEEPER_DAILY_CALLS ?? "").trim();
  let allowance: number | null = null;
  if (raw !== "") {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < MIN_ALLOWANCE || n > MAX_ALLOWANCE)
      throw new Error(
        `KEEPER_DAY_CALLS=${raw} is refused: it must be a whole number from ${MIN_ALLOWANCE} (the guard, the duty reserve and one transaction) to ${MAX_ALLOWANCE}`,
      );
    allowance = n;
  } else if (old !== "") {
    const n = Number(old);
    if (Number.isInteger(n) && n >= MIN_ALLOWANCE && n <= MAX_ALLOWANCE) allowance = n;
    warnings.push(
      allowance === null
        ? "KEEPER_DAILY_CALLS is too small to be the day's allowance (set KEEPER_DAY_CALLS): the day has no allowance"
        : "KEEPER_DAILY_CALLS is read as KEEPER_DAY_CALLS for this release: rename it",
    );
  }
  const state = (env.KEEPER_DAY_STATE ?? "").trim();
  const race = (env.KEEPER_RACE_STATE ?? "").trim();
  return { allowance, statePath: state !== "" ? state : race !== "" ? `${race}.day` : null, warnings };
}
