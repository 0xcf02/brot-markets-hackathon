/**
 * Purpose: the team's dashboard at /admin, drawn on the server from the indexer's metrics (load.ts), laid out after the
 *          founders' reference of 2026-10-19: Brot's revenue as the page's hero; then the chart (volume, revenue or
 *          active wallets per month, week or day), the revenue statement, the revenue on the way and the fee vault
 *          beside ten tiles (volume, wallets, WAU, DAU, revenue of 24 hours and 7 days, TVL, retention, campaigns,
 *          creators); then the campaigns by kind, sides and status, and the three rankings. The header says how fresh the indexer is.
 *          Devnet SOL, test money, until mainnet.
 * Version: 0.2.1
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { CLUSTER } from "@/lib/config";
import { AutoRefresh } from "./auto-refresh";
import { BarList } from "./bar-list";
import { ago, count, sol } from "./format";
import { KindLabel } from "./kind-label";
import { OverviewTiles, RevenueHero, Section } from "./kpi-rows";
import { LargestEntries, TopCampaigns, TopWallets } from "./rankings";
import { SidesPanel } from "./sides-panel";
import { PendingCard } from "./pending-card";
import { RevenueStatement } from "./statement";
import { VaultCard } from "./vault-card";
import { VolumeChart } from "./volume-chart";

export function Dashboard({ metrics: m }: { metrics: AdminMetrics }) {
  const { campaigns: c, wallets: w } = m;
  return (
    <div className="space-y-7" data-testid="admin-dashboard">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 font-display text-4xl font-bold">Dashboard</h1>
          <p className="m-0 text-sm text-muted">
            {CLUSTER} · indexed to slot {Number(m.as_of_slot).toLocaleString("en-US")}
            {m.chain_time ? ` · last event ${ago(m.chain_time, m.judged_at)}` : ""}
          </p>
        </div>
        <AutoRefresh />
      </header>

      <RevenueHero metrics={m} />
      <div className="grid grid-cols-1 gap-4 min-[1180px]:grid-cols-2">
        <div className="order-2 min-w-0 space-y-4 min-[1180px]:order-1">
          <VolumeChart series={m.series} />
          <RevenueStatement metrics={m} />
          <PendingCard metrics={m} />
          <VaultCard />
        </div>
        <OverviewTiles metrics={m} className="order-1 min-[1180px]:order-2" />
      </div>

      <Section id="admin-campaigns" title="Campaigns">
        <div className="grid grid-cols-1 gap-4 min-[1180px]:grid-cols-3">
          <Card as="section" aria-labelledby="admin-kinds" className="space-y-4 p-4">
            <h2 id="admin-kinds" className="panel-head">
              Campaigns by type
            </h2>
            <BarList
              label="Campaigns by type"
              rows={c.by_kind.map((k) => ({
                key: k.kind,
                label: <KindLabel kind={k.kind} />,
                value: k.campaigns,
                shown: count(k.campaigns),
                aside: sol(k.volume),
              }))}
            />
          </Card>
          <SidesPanel metrics={m} />
          <Card as="section" aria-labelledby="admin-status" className="space-y-4 p-4">
            <h2 id="admin-status" className="panel-head">
              Campaigns by status
            </h2>
            <BarList
              label="Campaigns by status"
              rows={c.by_status.map((s) => ({
                key: s.status,
                label: s.status,
                value: s.campaigns,
                shown: count(s.campaigns),
              }))}
            />
          </Card>
        </div>
      </Section>

      <Section id="admin-rankings" title="Rankings">
        <TopCampaigns rows={c.top_by_volume} />
        <div className="grid grid-cols-1 gap-4 min-[1180px]:grid-cols-2">
          <TopWallets rows={w.top_by_volume} />
          <LargestEntries rows={w.largest_entries} now={m.judged_at} />
        </div>
      </Section>
    </div>
  );
}
