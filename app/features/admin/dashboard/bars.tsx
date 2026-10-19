/**
 * Purpose: the bars of the dashboard's chart (volume-chart.tsx), in HTML so they stay sharp at any width: one column
 *          per bucket, at most 24 px wide with 2 px of air between them, 4 px rounded at the top and square on the
 *          baseline, in the brand's orange (one series, so no legend: the card's title names it). The running bucket
 *          is hatched. Hairline grid with clean ticks; labels only on the tallest bar and the running one; every
 *          value in the tooltip, on hover and from the keyboard (arrow keys), and in each bar's accessible name.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { cx } from "@/components/ui/cx";
import { axis, short, strideFor } from "./chart-scale";

export type Bar = {
  key: string;
  /** The axis label, and the longer one (with the month or the year) for the first label shown. */
  tick: string;
  firstTick: string;
  name: string;
  value: number;
  shown: string;
  more: string;
};

const HATCH =
  "repeating-linear-gradient(135deg, var(--accent) 0 3px, color-mix(in srgb, var(--accent) 38%, var(--panel)) 3px 6px)";
const MOVES: Record<string, (i: number, last: number) => number> = {
  ArrowLeft: (i) => Math.max(0, i - 1),
  ArrowRight: (i, last) => Math.min(last, i + 1),
  Home: () => 0,
  End: (_, last) => last,
};

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function Bars({ bars, whole, label, running }: { bars: Bar[]; whole: boolean; label: string; running: string }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const last = bars.length - 1;
  const max = Math.max(0, ...bars.map((b) => b.value));
  const { top, ticks } = axis(max, whole);
  const tallest = bars.findIndex((b) => b.value === max && max > 0);
  const stride = strideFor(bars.length, width);
  // Labels count back from the running bucket, so it always has one; the first shown names its month or year.
  const firstShown = last % stride;
  const height = (v: number) => (v > 0 ? `max(2px, ${(v / top) * 100}%)` : "0");
  const onKey = (event: KeyboardEvent) => {
    const move = MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    setActive((i) => move(i ?? last, last));
  };
  const shown = active === null ? null : bars[active];
  return (
    <div ref={ref} className="space-y-1.5">
      <div className="relative h-56">
        {ticks.map((t) => (
          <div
            key={t}
            className="absolute right-0 left-9 border-t border-line"
            style={{ bottom: `${(t / top) * 100}%` }}
          >
            <span className="absolute -left-9 w-7 -translate-y-1/2 text-right text-[11px] text-dim tabular-nums">
              {short(t)}
            </span>
          </div>
        ))}
        <ol
          aria-label={`${label}. Arrow keys move between bars.`}
          tabIndex={0}
          onKeyDown={onKey}
          onFocus={() => setActive((i) => i ?? last)}
          onBlur={() => setActive(null)}
          className="absolute inset-y-0 right-0 left-9 m-0 flex list-none items-end gap-0.5 p-0 outline-offset-4"
        >
          {bars.map((b, i) => (
            <li
              key={b.key}
              aria-label={`${b.name}${i === last ? ` (${running})` : ""}: ${b.shown}, ${b.more}`}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
              className="relative flex h-full min-w-0 flex-1 items-end justify-center"
            >
              {(i === tallest || i === last) && b.value > 0 ? (
                <span
                  className="absolute text-[11px] font-semibold whitespace-nowrap text-muted tabular-nums"
                  style={{ bottom: `calc(${(b.value / top) * 100}% + 4px)` }}
                >
                  {short(b.value)}
                </span>
              ) : null}
              <div
                className={cx(
                  "w-full max-w-6 rounded-t-[4px]",
                  i !== last && "bg-accent",
                  active === i && "brightness-125",
                )}
                style={{ height: height(b.value), backgroundImage: i === last ? HATCH : undefined }}
              />
            </li>
          ))}
        </ol>
        {shown ? (
          <div
            aria-live="polite"
            className="pointer-events-none absolute -top-2 z-10 rounded-md border border-line bg-raised px-3 py-2 text-xs whitespace-nowrap shadow-[var(--shadow-pop)]"
            style={{
              left: `calc(36px + (100% - 36px) * ${(active! + 0.5) / bars.length})`,
              transform: `translateX(-${last === 0 ? 50 : (active! / last) * 100}%)`,
            }}
          >
            <p className="m-0 text-sm font-semibold text-text tabular-nums">{shown.shown}</p>
            <p className="m-0 text-dim">
              {shown.name}
              {active === last ? ` · ${running}` : ""}
            </p>
            <p className="m-0 text-dim">{shown.more}</p>
          </div>
        ) : null}
      </div>
      <div className="ml-9 flex h-4 gap-0.5 text-[11px] text-dim" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={b.key} className="relative min-w-0 flex-1">
            {(last - i) % stride === 0 ? (
              <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">
                {i === firstShown ? b.firstTick : b.tick}
              </span>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  );
}
