/**
 * Purpose: what the Build log page opens with, on the server, after the guard: the saved weeks (store.ts), the chain's
 *          two figures from the dashboard's own read of the indexer (bakers: every wallet that entered a campaign;
 *          campaigns: every campaign opened), and the week to edit: this UTC week's saved one, or a new one numbered
 *          after the last, carrying the last week's typed figures and the chain's fresh ones.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import "server-only";

import { requireAdminSession } from "../access/guard";
import { loadAdminMetrics } from "../dashboard/load";
import { draftOf } from "./draft";
import { mondayOf, type StoredWeek, type WeekInput } from "./schemas";
import { readLog } from "./store";

export type BuildLogPage = {
  weeks: StoredWeek[];
  storeProblem: "not_configured" | "unreadable" | null;
  chain: { bakers: number; campaigns: number } | null;
  draft: WeekInput;
  /** The draft is a week already saved (editing it), not a new one. */
  editing: boolean;
};

export async function loadBuildLog(now = Date.now()): Promise<BuildLogPage> {
  await requireAdminSession();
  const [log, metrics] = await Promise.all([readLog(), loadAdminMetrics()]);
  const chain = metrics.ok
    ? { bakers: Number(metrics.metrics.wallets.bakers), campaigns: Number(metrics.metrics.campaigns.total) }
    : null;
  const weeks = log.ok ? log.weeks : [];
  const monday = mondayOf(now);
  return {
    weeks,
    storeProblem: log.ok ? null : log.reason,
    chain,
    draft: draftOf(weeks, monday, chain),
    editing: weeks.some((w) => w.starts === monday),
  };
}
