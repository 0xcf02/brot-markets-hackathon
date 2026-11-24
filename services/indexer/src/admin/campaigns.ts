/**
 * Purpose: the team's campaign metrics (the admin panel), from the indexer's `campaigns` and `entries`: how many were
 *          opened, by a team key or by another wallet; by kind (with each kind's volume), by status and by recorded
 *          outcome; by their pools now (both sides, one side, empty); the entries per side; and the ten campaigns with
 *          the most volume, with their entries and distinct bakers. A campaign is an opening of an address: a closed
 *          campaign's address can carry a new one, so every count is per (address, opening).
 *          Since Sprint 47's fix round, read through the metric views: house demonstrations out (metric-views.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 47 (lane qs)
 *
 * Volume here is the sum of the campaign's entries, as in money.ts, so the kinds and the top list add up to the total.
 */
import { ADMIN_RANKING_SIZE, type AdminMetrics } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { lamportSum, many, one } from "./sql";

type Campaigns = AdminMetrics["campaigns"];

/** The campaign's volume: its entries' lamports, summed in SQL. */
const CAMPAIGN_VOLUME = `(SELECT SUM(CAST(e.amount AS INTEGER)) FROM metric_entries e
  WHERE e.campaign = c.address AND e.opening = c.opening)`;

function counts(store: Store) {
  return one<{
    total: number;
    team: number | null;
    yes: number | null;
    no: number | null;
    void: number | null;
    two: number | null;
    one_side: number | null;
    empty: number | null;
  }>(
    store,
    `SELECT COUNT(*) AS total, SUM(creator_is_team) AS team,
       SUM(outcome = 'Yes') AS yes, SUM(outcome = 'No') AS no, SUM(outcome = 'Void') AS void,
       SUM(pool_yes != '0' AND pool_no != '0') AS two,
       SUM((pool_yes = '0') != (pool_no = '0')) AS one_side,
       SUM(pool_yes = '0' AND pool_no = '0') AS empty
     FROM metric_campaigns`,
  );
}

function topByVolume(store: Store): Campaigns["top_by_volume"] {
  const rows = many<{
    address: string;
    opening: number;
    id: string;
    kind: string;
    status: string;
    creator_is_team: number;
    pool_yes: string;
    pool_no: string;
    volume: string;
    entries: number;
    bakers: number;
  }>(
    store,
    `SELECT c.address, c.opening, c.id, c.kind, c.status, c.creator_is_team, c.pool_yes, c.pool_no,
       ${lamportSum("e.amount")} AS volume, COUNT(*) AS entries, COUNT(DISTINCT e.baker) AS bakers
     FROM metric_entries e JOIN metric_campaigns c ON c.address = e.campaign AND c.opening = e.opening
     WHERE c.currency != 'Usdc' GROUP BY e.campaign, e.opening
     ORDER BY SUM(CAST(e.amount AS INTEGER)) DESC, c.opens_at DESC, c.address
     LIMIT $limit`,
    { limit: ADMIN_RANKING_SIZE },
  );
  return rows.map((r) => ({
    ...r,
    creator_is_team: r.creator_is_team === 1,
    entries: String(r.entries),
    bakers: String(r.bakers),
  }));
}

export function campaigns(store: Store): Campaigns {
  const c = counts(store);
  const n = (value: number | null) => String(value ?? 0);
  const byKind = many<{ kind: string; campaigns: number; volume: string }>(
    store,
    `SELECT kind, COUNT(*) AS campaigns, ${lamportSum("v")} AS volume
     FROM (SELECT c.kind, ${CAMPAIGN_VOLUME} AS v FROM metric_campaigns c WHERE c.currency != 'Usdc')
     GROUP BY kind ORDER BY campaigns DESC, kind`,
  );
  const byStatus = many<{ status: string; campaigns: number }>(
    store,
    "SELECT status, COUNT(*) AS campaigns FROM metric_campaigns GROUP BY status ORDER BY campaigns DESC, status",
  );
  const sides = one<{ yes: number | null; no: number | null }>(
    store,
    "SELECT SUM(side = 'Yes') AS yes, SUM(side = 'No') AS no FROM metric_entries",
  );
  const decided = (c.yes ?? 0) + (c.no ?? 0) + (c.void ?? 0);
  return {
    total: n(c.total),
    by_team: n(c.team),
    by_others: String(c.total - (c.team ?? 0)),
    by_kind: byKind.map((k) => ({ ...k, campaigns: String(k.campaigns) })),
    by_status: byStatus.map((s) => ({ ...s, campaigns: String(s.campaigns) })),
    by_outcome: { yes: n(c.yes), no: n(c.no), void: n(c.void), unresolved: String(c.total - decided) },
    by_sides: { two_sided: n(c.two), one_sided: n(c.one_side), empty: n(c.empty) },
    entries_by_side: { yes: n(sides.yes), no: n(sides.no) },
    top_by_volume: topByVolume(store),
  };
}
