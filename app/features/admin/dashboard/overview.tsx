/**
 * Purpose: what the dashboard took from the founders' reference (2026-10-19): the hero, Brot's revenue all-time with
 *          its last 24 hours and 7 days and what is still on the way (pending-card.tsx); and the activity beside the
 *          chart, DAU, WAU and the 7-day retention, stacked to the chart's height.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * Revenue is Brot's fees as collected (`FeeCollected`), not what is left after costs: the costs (the keeper's
 * transactions, the servers, the RPC) are not on the chain the indexer reads, and the hero says so.
 */
import type { AdminMetrics } from "@brot/sdk/schemas";

import { count, rate, sol, solExact, solRange } from "./format";
import { HeroCard, StatTile } from "./stat-tile";

export function RevenueHero({ metrics }: { metrics: AdminMetrics }) {
  const { fees, pending: p } = metrics;
  const brot = fees.brot;
  const [low, high] = [BigInt(p.recorded) + BigInt(p.open_low), BigInt(p.recorded) + BigInt(p.open_high)].map(String);
  return (
    <HeroCard
      label="Brot revenue (all-time)"
      value={sol(brot.total)}
      title={solExact(brot.total)}
      note={`Brot's fees collected from ${count(brot.campaigns)} campaigns. Costs are not counted yet.`}
      side={[
        { term: "Last 24 hours", value: sol(brot.last_24h), title: solExact(brot.last_24h) },
        { term: "Last 7 days", value: sol(brot.last_7d), title: solExact(brot.last_7d) },
        { term: "On the way", value: solRange(low, high), title: `${solExact(low)} to ${solExact(high)}` },
      ]}
    />
  );
}

export function ActivityTiles({ metrics }: { metrics: AdminMetrics }) {
  const w = metrics.wallets;
  const { base, returned } = w.retention_7d;
  return (
    <div className="grid grid-cols-1 gap-4 min-[620px]:grid-cols-3 min-[1180px]:grid-cols-1 min-[1180px]:grid-rows-3">
      <StatTile
        testId="metric-dau"
        label="DAU"
        value={count(w.active_24h)}
        note="wallets active in the last 24 hours"
      />
      <StatTile testId="metric-wau" label="WAU" value={count(w.active_7d)} note="wallets active in the last 7 days" />
      <StatTile
        testId="metric-retention"
        label="7-day retention"
        value={rate(returned, base)}
        note={
          base === "0"
            ? "no wallet was active 14 to 7 days ago"
            : `${count(returned)} of ${count(base)} wallets came back`
        }
      />
    </div>
  );
}
