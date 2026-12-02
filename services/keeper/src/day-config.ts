/**
 * Purpose: the keeper's day settings from the environment (Sprint 54, lane qs, the day's stage 1; design v2 section 0 and L4). `KEEPER_DAY_CALLS` is `A`,
 *          the day's allowance in calls, the ONE setting the arithmetic is written in: no default in code. `KEEPER_DAY_STATE` is the day file's path,
 *          defaulting to `${KEEPER_RACE_STATE}.day`; with neither the count lives in memory (the word `no_state`). **No setting here ever stops the
 *          keeper** (fix round, the red team's M5): unset, the day says `no_allowance` / `no_state`; a `KEEPER_DAY_CALLS` that is mistyped or out of reason
 *          (`13,600`, `13_600`, `1500`, over 1,000,000) is warned of ONCE at start and the day says `no_allowance` too (nothing acts on it in stage 1, and
 *          a keeper that resolves money deadlines must not stay down for a typo). The least allowance comes from the keeper's batch (`minAllowance`:
 *          `GUARD` + `DUTY_CALLS` + `batchMax` + 57 = 1,867 at batch 10, the default, and 1,869 at batch 12, the most). The old `KEEPER_DAILY_CALLS`
 *          (call-budget.ts, which still GATES until stage 2 and reads only that name) is read as `A` while `KEEPER_DAY_CALLS` is unset, with a warning
 *          to KEEP it until stage 2: renamed, the gate falls back to its default.
 * Version: 0.2.0 (the fix round: a typo warns, never stops; the least by batch; the old name is kept; 0.1.0)
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { minAllowance } from "./day-props";

export const MAX_ALLOWANCE = 1_000_000;
export type DayConfig = { allowance: number | null; statePath: string | null; warnings: string[] };

/** `batchMax` is the keeper's `KEEPER_SETTLE_BATCH` (default 10, at most 12); it sets the least allowance. */
export function dayConfigFromEnv(env: Record<string, string | undefined> = process.env, batchMax = 10): DayConfig {
  const warnings: string[] = [];
  const raw = (env.KEEPER_DAY_CALLS ?? "").trim();
  const old = (env.KEEPER_DAILY_CALLS ?? "").trim();
  const least = minAllowance(batchMax);
  const reasonable = (n: number) => Number.isInteger(n) && n >= least && n <= MAX_ALLOWANCE;
  let allowance: number | null = null;
  if (raw !== "") {
    const n = Number(raw);
    if (reasonable(n)) allowance = n;
    else
      warnings.push(
        `KEEPER_DAY_CALLS=${raw.slice(0, 40)} is not a whole number from ${least} (at batch ${batchMax}: the guard, the duty reserve, one transaction) to ${MAX_ALLOWANCE}: the day has no allowance (no_allowance); nothing is shut`,
      );
  } else if (old !== "") {
    const n = Number(old);
    if (reasonable(n)) allowance = n;
    warnings.push(
      allowance === null
        ? "KEEPER_DAILY_CALLS is too small to be the day's allowance (set KEEPER_DAY_CALLS): the day has no allowance"
        : "KEEPER_DAILY_CALLS is read as KEEPER_DAY_CALLS for this release: KEEP it until stage 2, call-budget.ts still reads only that name and gates on it",
    );
  }
  const state = (env.KEEPER_DAY_STATE ?? "").trim();
  const race = (env.KEEPER_RACE_STATE ?? "").trim();
  return { allowance, statePath: state !== "" ? state : race !== "" ? `${race}.day` : null, warnings };
}
