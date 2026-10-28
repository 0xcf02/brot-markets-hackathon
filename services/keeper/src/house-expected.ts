/**
 * Purpose: which house openings the team's schedule expects (Sprint 33's fix round; red team L3, diff-audit M): an
 *          opening by the house opener is expected only when, at its own opening time, a due period of the schedule
 *          (house-schedule.ts's `dueOf`) has the same kind and the same deadline, the very terms the house cycle asks
 *          the program for. Anything else that key opens is a leaked or misused key until shown otherwise, and the watch
 *          raises `team_key_opening` for it (watch-rules.ts). The schedule is read once, at the keeper's start
 *          (`KEEPER_HOUSE_SCHEDULE`); without it no opening of that key is expected, so each one raises the alert.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import type { Campaign } from "@brot/sdk/read";

import { dueOf, loadSchedule, type HouseSchedule } from "./house-schedule";

/** Whether `schedule` expects `c`: a due period at its opening time with its kind and its deadline. */
export const scheduledBy =
  (schedule: HouseSchedule) =>
  (c: Pick<Campaign, "kind" | "opensAt" | "deadlineAt">): boolean =>
    dueOf(schedule, c.opensAt).some((d) => d.kind === Number(c.kind) && d.deadlineAt === c.deadlineAt);

/** The schedule's test from its file, or null when the keeper has none (every house-opener opening is then unexpected). */
export const scheduledFrom = (path: string | null) => (path === null ? null : scheduledBy(loadSchedule(path)));
