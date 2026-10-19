/**
 * Purpose: a ranked list of magnitudes as thin horizontal bars (the dashboard's campaigns by kind and by status): each
 *          row names its item (with the kind's own tile, so identity is never colour alone), its value in text, a
 *          secondary value, and a single-hue bar against the largest row, 4 px rounded and anchored at the left. The
 *          numbers are always printed, so the bars are a reading aid, never the only carrier.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { ReactNode } from "react";

import { barWidth } from "./format";

export type BarRow = { key: string; label: ReactNode; value: string; shown: string; aside?: string };

export function BarList({ rows, label }: { rows: readonly BarRow[]; label: string }) {
  const max = rows.reduce((m, r) => (BigInt(r.value) > m ? BigInt(r.value) : m), 0n).toString();
  if (rows.length === 0) return <p className="m-0 text-sm text-dim">Nothing yet.</p>;
  return (
    <ul aria-label={label} className="m-0 grid list-none gap-3 p-0">
      {rows.map((row) => (
        <li key={row.key} className="grid gap-1.5">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 truncate">{row.label}</span>
            <span className="shrink-0 tabular-nums">
              <b className="font-semibold">{row.shown}</b>
              {row.aside ? <span className="ml-2 text-xs text-dim">{row.aside}</span> : null}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-track" aria-hidden="true">
            <div className="h-full rounded-full bg-accent" style={{ width: barWidth(row.value, max) }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
