/**
 * Purpose: "My campaigns" for a wallet that opened at least one: three figures in the cards of "My entries" (the
 *          campaigns opened, all time, live and answered; the entries in their campaigns, with beside them the 1%
 *          every live pot would pay if it split now; the creator's 1% received, with what is still waiting), "Open
 *          another campaign", the figures by period with their chart (period-section.tsx), then the campaigns in two
 *          lists, live with their countdowns and answered (opened-row.tsx). Every amount exact, in its campaign's currency;
 *          the figures count SOL campaigns, a USDC campaign's are apart (37b's fix round).
 * Version: 0.2.0 (the estimate beside the entries, the periods and the countdowns; 0.1.0, the page)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import Link from "next/link";
import { Plus } from "lucide-react";

import { exactSol } from "@/features/campaign-page/copy-states";
import type { Row } from "@/features/my-entries/model";
import { MC } from "./copy";
import type { CreatorView } from "./model";
import type { UsdcFigures } from "./usdc-figures";
import { usdcText } from "@/features/usdc/money";
import { OpenedRow } from "./opened-row";
import { PeriodSection, type PeriodsInput } from "./period-section";

function Figure(props: { label: string; value: string; aside?: string; note: string; testId: string }) {
  return (
    <div className="pg-stat">
      <small>{props.label}</small>
      <div className="mc-figure">
        <b className="num" data-testid={props.testId}>
          {props.value}
        </b>
        {props.aside ? (
          <em className="mc-aside num" data-testid={`${props.testId}-aside`}>
            {props.aside}
          </em>
        ) : null}
      </div>
      <span>{props.note}</span>
    </div>
  );
}

/** The dashboard's inputs beyond the rows: the periods, the all-time entries it could not count, the live estimate. */
/** `share`, the SOL campaigns' view; `usdc`, the USDC campaigns' figures, apart (37b's fix round, FD 2026-10-31). */
export type Extra = { periods: PeriodsInput; uncounted: number; estimate: bigint; share: CreatorView; usdc: UsdcFigures };

function List(props: { id: string; title: string; hint: string; none: string; rows: Row[]; onChange: () => void }) {
  return (
    <section className="pg-sec" aria-labelledby={props.id}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={props.id} className="t-section">
          {props.title}
        </h2>
        <span className="text-xs font-semibold text-muted">
          {props.rows.length} · {props.hint}
        </span>
      </div>
      {props.rows.length === 0 ? (
        <p className="pg-none">{props.none}</p>
      ) : (
        <ul className="pg-entries">
          {props.rows.map((row) => (
            <OpenedRow key={row.campaign} row={row} onChange={props.onChange} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function CreatorDashboard(props: { view: CreatorView; extra: Extra; onChange: () => void }) {
  const { view, onChange } = props;
  const { periods, uncounted, estimate, share: sol, usdc } = props.extra;
  const opened = view.live.length + view.answered.length;
  const entriesNote =
    MC.stats.entriesNote +
    (estimate > 0n ? MC.stats.estimateNote : "") +
    (uncounted > 0 ? MC.stats.uncounted(uncounted) : "");
  const shareNote = sol.shareWaiting > 0n ? MC.stats.shareWaiting(exactSol(sol.shareWaiting)) : MC.stats.shareNone;
  return (
    <div className="pg" data-testid="creator-dashboard">
      <div
        className="pg-stats"
        data-perch="mc-stats"
        data-perch-x="0.94"
        data-perch-size="0.8"
        data-perch-say="Counted to the lamport."
      >
        <Figure
          label={MC.stats.opened}
          value={String(opened)}
          note={MC.stats.openedNote(view.live.length, view.answered.length)}
          testId="opened-count"
        />
        <Figure
          label={MC.stats.entries}
          value={`${exactSol(periods.all.entries)} SOL`}
          aside={estimate > 0n ? MC.stats.estimate(exactSol(estimate)) : undefined}
          note={entriesNote}
          testId="entries-total"
        />
        <Figure
          label={MC.stats.share}
          value={`${exactSol(sol.shareReceived)} SOL`}
          note={shareNote}
          testId="share-received"
        />
        {usdc.campaigns > 0 ? (
          <Figure
            label={MC.stats.usdc}
            value={`${usdcText(usdc.entries)} USDC`}
            note={MC.stats.usdcNote(usdcText(usdc.shareReceived), usdcText(usdc.shareWaiting))}
            testId="usdc-figures"
          />
        ) : null}
      </div>
      <div className="cluster">
        <Link className="cta" href="/open">
          <span>
            <Plus className="size-4" aria-hidden="true" />
            {MC.openAnother}
          </span>
        </Link>
        <Link className="btn quiet" href="/fees">
          {MC.howPaid}
        </Link>
      </div>
      <PeriodSection {...periods} />
      <List id="mc-live" title={MC.live} hint={MC.liveHint} none={MC.noLive} rows={view.live} onChange={onChange} />
      <List
        id="mc-answered"
        title={MC.answered}
        hint={MC.answeredHint}
        none={MC.noAnswered}
        rows={view.answered}
        onChange={onChange}
      />
    </div>
  );
}
