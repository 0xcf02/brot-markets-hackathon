/**
 * Purpose: the team's wallet metrics (the admin panel), from the indexer's `entries` and `campaigns`: every wallet that
 *          entered or opened a campaign, the bakers, the creators (and those that are not a team key), the wallets
 *          active in the last 24 hours and 7 days (an entry by its block time, an opening by its `opens_at`), the 7-day
 *          retention (of the wallets active 14 to 7 days ago, those active again since), the ten wallets that entered
 *          the most SOL, and the ten largest single entries.
 *          Since Sprint 47's fix round, read through the metric views: house demonstrations out (metric-views.ts).
 * Version: 0.2.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 47 (lane qs)
 *
 * These rows carry addresses, which no public route does (the privacy review, TP §8.2). An entry the node gave no block
 * time is counted in the totals and never as active.
 */
import { ADMIN_RANKING_SIZE, type AdminMetrics } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { DAY, lamportSum, many, notUsdc, one } from "./sql";

type Wallets = AdminMetrics["wallets"];

/** Every act of a wallet with its time: its entries, and the campaigns it opened (series.ts groups them too). */
export const ACTS = `SELECT baker AS wallet, block_time AS t FROM metric_entries UNION ALL SELECT creator AS wallet, opens_at AS t
  FROM metric_campaigns`;

function topByVolume(store: Store): Wallets["top_by_volume"] {
  const rows = many<{ wallet: string; volume: string; entries: number; campaigns: number }>(
    store,
    `SELECT baker AS wallet, ${lamportSum("amount")} AS volume, COUNT(*) AS entries,
       COUNT(DISTINCT campaign || '#' || opening) AS campaigns
     FROM metric_entries x WHERE ${notUsdc("x")} GROUP BY baker ORDER BY SUM(CAST(amount AS INTEGER)) DESC, baker LIMIT $limit`,
    { limit: ADMIN_RANKING_SIZE },
  );
  return rows.map((r) => ({ ...r, entries: String(r.entries), campaigns: String(r.campaigns) }));
}

function largestEntries(store: Store): Wallets["largest_entries"] {
  const rows = many<{
    wallet: string;
    amount: string;
    side: string;
    campaign: string;
    opening: number;
    signature: string;
    block_time: number | null;
  }>(
    store,
    `SELECT baker AS wallet, amount, side, campaign, opening, signature, block_time FROM metric_entries x
     WHERE ${notUsdc("x")} ORDER BY CAST(amount AS INTEGER) DESC, slot, signature, ix_index, inner_index LIMIT $limit`,
    { limit: ADMIN_RANKING_SIZE },
  );
  return rows.map((r) => ({
    ...r,
    side: r.side === "Yes" ? ("yes" as const) : ("no" as const),
    block_time: r.block_time === null ? null : String(r.block_time),
  }));
}

function retention(store: Store, now: number): Wallets["retention_7d"] {
  const row = one<{ base: number; returned: number | null }>(
    store,
    `SELECT COUNT(*) AS base, SUM(back) AS returned FROM (
       SELECT wallet, MAX(t >= $week) AS back FROM (${ACTS}) WHERE t >= $fortnight
       GROUP BY wallet HAVING SUM(t < $week) > 0)`,
    { week: now - 7 * DAY, fortnight: now - 14 * DAY },
  );
  return { base: String(row.base), returned: String(row.returned ?? 0) };
}

export function wallets(store: Store, now: number): Wallets {
  const acts = one<{ total: number; day: number; week: number }>(
    store,
    `SELECT COUNT(DISTINCT wallet) AS total,
       COUNT(DISTINCT CASE WHEN t >= $day THEN wallet END) AS day,
       COUNT(DISTINCT CASE WHEN t >= $week THEN wallet END) AS week
     FROM (${ACTS})`,
    { day: now - DAY, week: now - 7 * DAY },
  );
  const bakers = one<{ n: number }>(store, "SELECT COUNT(DISTINCT baker) AS n FROM metric_entries").n;
  const creators = one<{ all: number; outside: number }>(
    store,
    `SELECT COUNT(DISTINCT creator) AS "all",
       COUNT(DISTINCT CASE WHEN creator_is_team = 0 THEN creator END) AS outside FROM metric_campaigns`,
  );
  return {
    total: String(acts.total),
    bakers: String(bakers),
    creators: String(creators.all),
    creators_outside_team: String(creators.outside),
    active_24h: String(acts.day),
    active_7d: String(acts.week),
    retention_7d: retention(store, now),
    top_by_volume: topByVolume(store),
    largest_entries: largestEntries(store),
  };
}
