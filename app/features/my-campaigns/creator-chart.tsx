/**
 * Purpose: the chart of "My campaigns", the team panel's own (features/admin/dashboard/volume-chart.tsx), as Ronaldo
 *          asked (2026-10-20): the same card, the same two segmented controls in its head, the same bars (bars.tsx:
 *          the running bucket hatched, labels on the tallest and the running bar, every value on hover, from the
 *          keyboard and in each bar's name) and the same axis, bucket names and amounts (chart-scale.ts, format.ts),
 *          over the creator's own buckets (periods.ts): the SOL entered into its campaigns, its 1% received, or its
 *          bakers, per month, week or day in UTC. Volume and bakers come from the indexer; until it answers, those two
 *          show the note instead of empty bars. The net is not a bar (it is mostly below zero): the blocks above say it.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { useState } from "react";

import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { Bars, type Bar } from "@/features/admin/dashboard/bars";
import { bucketName, tickLabel } from "@/features/admin/dashboard/chart-scale";
import { count, sol } from "@/features/admin/dashboard/format";
import { MC } from "./copy";
import { bucketsOf, type Bucket, type Grain, type Inputs } from "./periods";

type Measure = (typeof MC.chart.measures)[number]["id"];
const LAMPORTS = 1e9;

const entries = (n: number) => `${count(String(n))} ${n === 1 ? "entry" : "entries"}`;
const bakers = (n: number) => `${count(String(n))} ${n === 1 ? "baker" : "bakers"}`;

function barOf(b: Bucket, measure: Measure, period: Grain): Bar {
  const start = String(b.start);
  const lamports = measure === "volume" ? b.volume : b.share;
  return {
    key: start,
    tick: tickLabel(start, period, false),
    firstTick: tickLabel(start, period, true),
    name: bucketName(start, period),
    value: measure === "bakers" ? b.bakers : Number(lamports) / LAMPORTS,
    shown: measure === "bakers" ? bakers(b.bakers) : sol(String(lamports)),
    more:
      measure === "share"
        ? MC.chart.shareMore
        : measure === "volume"
          ? `${entries(b.entries)} · ${bakers(b.bakers)}`
          : entries(b.entries),
  };
}

export function CreatorChart(props: { inputs: Inputs; now: bigint; entriesKnown: boolean; waiting: string }) {
  const [measure, setMeasure] = useState<Measure>("volume");
  const [period, setPeriod] = useState<Grain>("month");
  const m = MC.chart.measures.find((x) => x.id === measure)!;
  const p = MC.chart.periods.find((x) => x.id === period)!;
  const title = `${m.title} ${p.per}`;
  const bars = bucketsOf(props.inputs, period, props.now).map((b) => barOf(b, measure, period));
  return (
    <Card as="section" aria-labelledby="mc-chart" className="space-y-4 p-4" data-testid="creator-chart">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="mc-chart" className="m-0 text-[15px] font-semibold">
            {title}
          </h3>
          <p className="m-0 text-xs text-dim">{m.unit}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented
            label="Measure"
            items={MC.chart.measures}
            value={measure}
            onChange={(id) => setMeasure(id as Measure)}
          />
          <Segmented label="Period" items={MC.chart.periods} value={period} onChange={(id) => setPeriod(id as Grain)} />
        </div>
      </div>
      {measure !== "share" && !props.entriesKnown ? (
        <p className="m-0 text-xs text-dim">{props.waiting}</p>
      ) : (
        <Bars bars={bars} whole={measure === "bakers"} label={title} running={p.running} />
      )}
      <p className="m-0 text-xs text-dim">{MC.chart.caption(p.running)}</p>
    </Card>
  );
}
