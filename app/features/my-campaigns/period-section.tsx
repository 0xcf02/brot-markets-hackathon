/**
 * Purpose: "By period" in "My campaigns": the creator's figures today, this week, this month and all time
 *          (period-blocks.tsx), the team panel's chart by month, week or day (creator-chart.tsx), and what the figures
 *          leave out: the
 *          net's definition always; the indexer reading, not answering, or not knowing a campaign yet; and a history
 *          read only in part.
 * Version: 0.1.1 (the team panel's chart; 0.1.0, the section)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { MC } from "./copy";
import { CreatorChart } from "./creator-chart";
import { PeriodBlocks } from "./period-blocks";
import { currentOf, type Figures, type Inputs } from "./periods";
import type { EntriesByTime } from "./use-entries-by-time";

export type PeriodsInput = { inputs: Inputs; now: bigint; all: Figures; timed: EntriesByTime; partial: boolean };

export function PeriodSection({ inputs, now, all, timed, partial }: PeriodsInput) {
  const entriesKnown = timed.status === "ready";
  const waiting = timed.status === "loading" ? MC.periods.entriesLoading : MC.periods.entriesDown;
  const notes: string[] = [MC.periods.net];
  if (!entriesKnown) notes.push(waiting);
  if (timed.status === "ready" && timed.unknown > 0) notes.push(MC.periods.unknown(timed.unknown));
  if (partial) notes.push(MC.periods.partial);
  return (
    <section className="pg-sec" aria-labelledby="mc-periods" data-testid="creator-periods">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="mc-periods" className="t-section">
          {MC.periods.title}
        </h2>
        <span className="text-xs font-semibold text-muted">{MC.periods.hint}</span>
      </div>
      <PeriodBlocks current={currentOf(inputs, now)} all={all} entriesKnown={entriesKnown} />
      <CreatorChart inputs={inputs} now={now} entriesKnown={entriesKnown} waiting={waiting} />
      {notes.map((note) => (
        <p key={note} className="pg-note">
          {note}
        </p>
      ))}
    </section>
  );
}
