/**
 * Purpose: the dashboard's chart card (the founders' reference, 2026-10-19: "Monthly volume"): one measure at a time,
 *          volume, Brot's revenue or active wallets, per month, week or day in UTC, chosen with two segmented
 *          controls in the card's head. The buckets come from the indexer's series; leading empty ones are dropped
 *          (chart-scale.ts) and the running one is hatched, as the caption says. The bars are bars.tsx.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useState } from "react";
import type { AdminMetrics, AdminPeriod } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { Bars, type Bar } from "./bars";
import { bucketName, tickLabel, valueOf, visible, type Measure } from "./chart-scale";
import { count, sol } from "./format";

const MEASURES: { id: Measure; label: string; title: string; unit: string }[] = [
  { id: "volume", label: "Volume", title: "Volume", unit: "SOL entered, both sides" },
  { id: "revenue", label: "Revenue", title: "Brot revenue", unit: "SOL of Brot's fees collected" },
  { id: "wallets", label: "Wallets", title: "Active wallets", unit: "wallets that entered or opened" },
];
const PERIODS: { id: AdminPeriod; label: string; per: string; running: string }[] = [
  { id: "month", label: "Month", per: "per month", running: "this month so far" },
  { id: "week", label: "Week", per: "per week", running: "this week so far" },
  { id: "day", label: "Day", per: "per day", running: "today so far" },
];

const entries = (n: string) => `${count(n)} ${n === "1" ? "entry" : "entries"}`;
const wallets = (n: string) => `${count(n)} active ${n === "1" ? "wallet" : "wallets"}`;

export function VolumeChart({ series }: { series: AdminMetrics["series"] }) {
  const [measure, setMeasure] = useState<Measure>("volume");
  const [period, setPeriod] = useState<AdminPeriod>("month");
  const m = MEASURES.find((x) => x.id === measure)!;
  const p = PERIODS.find((x) => x.id === period)!;
  const bars: Bar[] = visible(series[period], period).map((b) => ({
    key: b.start,
    tick: tickLabel(b.start, period, false),
    firstTick: tickLabel(b.start, period, true),
    name: bucketName(b.start, period),
    value: valueOf(b, measure),
    shown: measure === "wallets" ? wallets(b.wallets) : sol(measure === "volume" ? b.volume : b.revenue),
    more:
      measure === "revenue"
        ? "Brot's fees collected"
        : measure === "volume"
          ? `${entries(b.entries)} · ${wallets(b.wallets)}`
          : entries(b.entries),
  }));
  const title = `${m.title} ${p.per}`;
  return (
    <Card as="section" aria-labelledby="admin-chart" className="space-y-4 p-4" data-testid="admin-chart">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="admin-chart" className="m-0 text-[15px] font-semibold">
            {title}
          </h2>
          <p className="m-0 text-xs text-dim">{m.unit}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented label="Measure" items={MEASURES} value={measure} onChange={(id) => setMeasure(id as Measure)} />
          <Segmented label="Period" items={PERIODS} value={period} onChange={(id) => setPeriod(id as AdminPeriod)} />
        </div>
      </div>
      <Bars bars={bars} whole={measure === "wallets"} label={title} running={p.running} />
      <p className="m-0 text-xs text-dim">UTC · the hatched bar is {p.running}, still running.</p>
    </Card>
  );
}
