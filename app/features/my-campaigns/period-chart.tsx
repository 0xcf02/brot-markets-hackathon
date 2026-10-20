/**
 * Purpose: the chart of "My campaigns", a simpler cousin of the team panel's: one bar per day, week or month (the last
 *          14 days, 12 weeks or 12 months, UTC), for the entries into the creator's campaigns, its 1% received, or
 *          the net. A net below zero hangs under the line in a paler bar. Each bar names its period and amount for a
 *          screen reader and on hover; the largest bar's amount is written under the chart. The entries wait for the
 *          indexer: until it answers, that choice shows the note instead of empty bars.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { MC } from "./copy";
import { GRAINS, netOf, seriesOf, signedSol, type Figures, type Grain, type Inputs } from "./periods";

type Metric = keyof typeof MC.chart.metric;
const METRICS: readonly Metric[] = ["entries", "share", "net"];
const VALUE: Record<Metric, (f: Figures) => bigint> = { entries: (f) => f.entries, share: (f) => f.share, net: netOf };

const abs = (n: bigint) => (n < 0n ? -n : n);
const when = (start: number, grain: Grain) =>
  new Date(start * 1000).toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...(grain === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }),
  });

function Choice<T extends string>(props: {
  label: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T;
  onPick: (t: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={props.label}>
      {props.options.map((option) => (
        <button key={option} type="button" aria-pressed={option === props.value} onClick={() => props.onPick(option)}>
          {props.names[option]}
        </button>
      ))}
    </div>
  );
}

export function PeriodChart(props: { inputs: Inputs; now: bigint; entriesKnown: boolean; waiting: string }) {
  const [grain, setGrain] = useState<Grain>("day");
  const [metric, setMetric] = useState<Metric>("entries");
  const points = seriesOf(props.inputs, grain, props.now);
  const values = points.map((p) => VALUE[metric](p.figures));
  const peak = values.reduce((top, v) => (abs(v) > abs(top) ? v : top), 0n);
  const max = abs(peak);
  const twoSided = values.some((v) => v < 0n);
  const percent = (v: bigint) => (max === 0n ? 0 : Number((abs(v) * 1000n) / max) / 10);
  const hidden = metric === "entries" && !props.entriesKnown;
  return (
    <div className="mc-chart">
      <div className="mc-chart-choices">
        <Choice label={MC.chart.metrics} options={METRICS} names={MC.chart.metric} value={metric} onPick={setMetric} />
        <Choice label={MC.chart.grains} options={GRAINS} names={MC.chart.grain} value={grain} onPick={setGrain} />
      </div>
      {hidden ? (
        <p className="pg-note">{props.waiting}</p>
      ) : (
        <>
          <ol
            className={cx("mc-bars", twoSided && "two")}
            aria-label={MC.chart.label(MC.chart.metric[metric], MC.chart.grain[grain])}
          >
            {points.map((point, i) => {
              const said = MC.chart.bar(when(point.start, grain), signedSol(values[i]));
              return (
                <li key={point.start} title={said}>
                  <span className="up" style={{ height: `${values[i] > 0n ? percent(values[i]) : 0}%` }} />
                  {twoSided ? (
                    <span className="down" style={{ height: `${values[i] < 0n ? percent(values[i]) : 0}%` }} />
                  ) : null}
                  <span className="sr-only">{said}</span>
                </li>
              );
            })}
          </ol>
          <div className="mc-axis" aria-hidden="true">
            <span>{when(points[0].start, grain)}</span>
            <span>{when(points[points.length - 1].start, grain)}</span>
          </div>
          <p className="pg-note">{max === 0n ? MC.chart.empty : MC.chart.top(signedSol(peak))}</p>
        </>
      )}
    </div>
  );
}
