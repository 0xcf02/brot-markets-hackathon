/**
 * Purpose: the dashboard's controls on "My entries" (2026-11-14): the filters as chips, each with its count but "All",
 *          the order (latest, biggest pot, biggest win), and the wallet's biggest win as a stat beside the totals,
 *          with the campaign it came from. The rules are dashboard.ts's; nothing here shows an entry that won nothing.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
"use client";

import Link from "next/link";

import { exactOf } from "@/features/usdc/money";
import { MINE } from "./copy";
import { FILTERS, SORTS, type BestWin, type Filter, type Sort } from "./dashboard";

type BarProps = {
  filter: Filter;
  sort: Sort;
  counts: Record<Filter, number>;
  onFilter: (filter: Filter) => void;
  onSort: (sort: Sort) => void;
};

/** "Waiting for payout" shows only while something waits; the chosen filter always shows. */
export function DashboardBar({ filter, sort, counts, onFilter, onSort }: BarProps) {
  const keys = FILTERS.filter((key) => key !== "waiting" || counts.waiting > 0 || filter === "waiting");
  return (
    <div className="home-bar-row" data-mine="dashboard">
      <div className="home-chips" role="group" aria-label={MINE.filtersLabel}>
        {keys.map((key) => (
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => onFilter(key)}>
            {MINE.filters[key]}
            {key !== "all" && counts[key] > 0 ? <span className="home-n">{counts[key]}</span> : null}
          </button>
        ))}
      </div>
      <div className="home-bar-end">
        <label className="home-select">
          <span>{MINE.sortLabel}</span>
          <select className="select" value={sort} onChange={(e) => onSort(e.target.value as Sort)}>
            {SORTS.map((key) => (
              <option key={key} value={key}>
                {MINE.sorts[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

/** The biggest win, as a stat: its multiple, what came back and the campaign, with the way to its Victory Screen. */
export function BestWinStat({ best }: { best: BestWin }) {
  const money = best.row.money ?? "SOL";
  return (
    <div className="pg-stat" data-mine="best-win">
      <small>{MINE.bestWin}</small>
      <b className="num">{best.multiple}</b>
      <span>
        {MINE.bestWinNote(exactOf(best.received, money), money)}{" "}
        {best.row.id ? (
          <Link href={`/c/${best.row.id}?win=1`} className="text-accent-soft hover:underline">
            {best.row.title}
          </Link>
        ) : (
          best.row.title
        )}
      </span>
    </div>
  );
}
