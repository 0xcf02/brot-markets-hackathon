/**
 * Purpose: the dashboard's figures (the founders' reference, 2026-10-19): the hero, Brot's revenue all-time with its
 *          last 24 hours and 7 days and what is on the way (pending-card.tsx); and ten tiles, two across even on a phone: volume (with what went back out), every wallet, WAU,
 *          DAU, Brot's revenue of the last 24 hours and 7 days, the reserve (TVL), the 7-day retention, the campaigns
 *          and the creator wallets. And the section heading the page's lower parts share.
 * Version: 0.2.1
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * Revenue is Brot's fees as collected (`FeeCollected`), not profit: the costs (the keeper's transactions, the servers,
 * the RPC) are not on the chain the indexer reads, and the hero says so.
 */
import type { ReactNode } from "react";
import type { AdminMetrics } from "@brot/sdk/schemas";

import { count, rate, sol, solExact, solRange } from "./format";
import { HeroCard, StatTile, type Tile } from "./stat-tile";

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="m-0 text-xs font-semibold tracking-[0.08em] text-dim uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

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

function tiles({ volume, reserve, fees, campaigns: c, wallets: w }: AdminMetrics): Tile[] {
  const { base, returned } = w.retention_7d;
  return [
    {
      ...{ testId: "metric-volume", label: "Volume", value: sol(volume.total), title: solExact(volume.total) },
      note: `${sol(volume.paid_out)} paid back · ${sol(volume.last_24h)} in 24 h`,
    },
    {
      ...{ testId: "metric-wallets", label: "Wallets", value: count(w.total) },
      note: `${count(w.bakers)} bakers · ${count(w.creators)} creators, all-time`,
    },
    { testId: "metric-wau", label: "WAU", value: count(w.active_7d), note: "active in the last 7 days" },
    { testId: "metric-dau", label: "DAU", value: count(w.active_24h), note: "active in the last 24 hours" },
    {
      ...{ testId: "metric-revenue-24h", label: "Revenue, 24 hours", value: sol(fees.brot.last_24h), accent: true },
      ...{ title: solExact(fees.brot.last_24h), note: "Brot's fees collected in the last 24 hours" },
    },
    {
      ...{ testId: "metric-revenue-7d", label: "Revenue, 7 days", value: sol(fees.brot.last_7d), accent: true },
      ...{ title: solExact(fees.brot.last_7d), note: "Brot's fees collected in the last 7 days" },
    },
    {
      ...{
        testId: "metric-reserve",
        label: "TVL (reserve)",
        value: sol(reserve.total),
        title: solExact(reserve.total),
      },
      note: `${sol(reserve.live)} live · ${sol(reserve.settling)} paying out`,
    },
    {
      ...{ testId: "metric-retention", label: "7-day retention", value: rate(returned, base) },
      note:
        base === "0"
          ? "no wallet was active 14 to 7 days ago"
          : `${count(returned)} of ${count(base)} wallets came back`,
    },
    {
      ...{ testId: "metric-campaigns", label: "Campaigns", value: count(c.total) },
      note: `${count(c.by_team)} by the team · ${count(c.by_others)} by other wallets`,
    },
    {
      ...{ testId: "metric-creators", label: "Creator wallets", value: count(w.creators) },
      note: `${count(w.creators_outside_team)} outside the team · earned ${sol(fees.creators.total)}`,
    },
  ];
}

export function OverviewTiles({ metrics, className }: { metrics: AdminMetrics; className?: string }) {
  return (
    <div className={`grid content-start grid-cols-2 gap-3 min-[620px]:gap-4 ${className ?? ""}`}>
      {tiles(metrics).map((tile) => (
        <StatTile key={tile.testId} {...tile} />
      ))}
    </div>
  );
}
