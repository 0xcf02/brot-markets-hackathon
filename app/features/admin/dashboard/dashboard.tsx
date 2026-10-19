/**
 * Purpose: the team's dashboard at /admin, drawn on the server from the indexer's metrics (load.ts). The first version's
 *          sections with the founders' reference merged in (2026-10-19): Brot's revenue as the page's hero; the money
 *          (volume, the reserve, Brot's fees, the creators' shares); the activity (the chart of volume, revenue or
 *          active wallets per month, week or day, with DAU, WAU and the 7-day retention beside it); the traction
 *          (campaigns, entries, wallets, creators); the revenue on the way; the campaigns by kind, sides and status;
 *          and the three rankings. The header says how fresh the indexer is. Devnet SOL, test money, until mainnet.
 * Version: 0.3.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { CLUSTER } from "@/lib/config";
import { AutoRefresh } from "./auto-refresh";
import { BarList } from "./bar-list";
import { ago, count, sol } from "./format";
import { KindLabel } from "./kind-label";
import { MoneyCards, Section, TractionCards } from "./kpi-rows";
import { ActivityTiles, RevenueHero } from "./overview";
import { LargestEntries, TopCampaigns, TopWallets } from "./rankings";
import { SidesPanel } from "./sides-panel";
import { PendingCard } from "./pending-card";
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

      <Section id="admin-money" title="Money">
        <MoneyCards metrics={m} />
      </Section>

      <Section id="admin-activity" title="Activity">
        <div className="grid grid-cols-1 gap-4 min-[1180px]:grid-cols-4">
          <div className="min-w-0 min-[1180px]:col-span-3">
            <VolumeChart series={m.series} />
          </div>
          <ActivityTiles metrics={m} />
        </div>
      </Section>

      <Section id="admin-traction" title="Traction">
        <TractionCards metrics={m} />
      </Section>

      <Section id="admin-revenue" title="Revenue">
        <PendingCard metrics={m} />
      </Section>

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
