/**
 * Purpose: which house openings the team's schedule expects (Sprint 33's fix rounds; red team L3, diff-audit M): an
 *          opening by the house opener is expected only when, at its own opening time, a due period of the schedule
 *          (house-schedule.ts's `dueOf`) carries every term the house cycle asks the program for: the kind, the
 *          direction, the feed, the metric account, the target, the epoch and the deadline; and only the first such
 *          opening of an (item, period) is expected, so a second one, as a leaked key would make, is not (fix round 2).
 *          Anything else that key opens raises `team_key_opening` (watch-rules.ts). The schedule is read once, at the
 *          keeper's start (`KEEPER_HOUSE_SCHEDULE`); without it no opening of that key is expected.
 * Version: 0.2.0 (fix round 2: every term, one opening per item and period)
 * Sprint:  33 (the team panel for v5, its fix rounds)
 */
import type { Campaign } from "@brot/sdk/read";

import type { OpenCampaign } from "./campaigns";
import { dueOf, loadSchedule, type Due, type HouseSchedule } from "./house-schedule";

type Terms = Pick<
  Campaign,
  "kind" | "direction" | "feedId" | "metricAccount" | "target" | "epoch" | "opensAt" | "deadlineAt"
>;

const sameBytes = (a: Uint8Array, b: ArrayLike<number>) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Whether the due period `d` carries every term of `c`. */
export const termsMatch = (d: Due, c: Terms): boolean =>
  d.kind === Number(c.kind) &&
  d.direction === Number(c.direction) &&
  sameBytes(d.feedId, c.feedId) &&
  d.metricAccount === c.metricAccount &&
  d.target === c.target &&
  d.epoch === c.epoch &&
  d.deadlineAt === c.deadlineAt;

/** The house opener's openings `schedule` expects: the first of each (item, period) whose terms all match. */
export const scheduledBy =
  (schedule: HouseSchedule) =>
  (openings: readonly OpenCampaign[]): ReadonlySet<string> => {
    const first = new Map<string, string>();
    const ordered = [...openings].sort(
      (a, b) =>
        Number(a.campaign.opensAt - b.campaign.opensAt) || (a.address < b.address ? -1 : a.address > b.address ? 1 : 0),
    );
    for (const { address, campaign: c } of ordered) {
      const due = dueOf(schedule, c.opensAt).find((d) => termsMatch(d, c));
      const key = due ? `${due.item.name}:${due.period}` : null;
      if (key !== null && !first.has(key)) first.set(key, address);
    }
    return new Set(first.values());
  };

/** The schedule's test from its file, or null when the keeper has none (every house-opener opening is then unexpected). */
export const scheduledFrom = (path: string | null) => (path === null ? null : scheduledBy(loadSchedule(path)));
