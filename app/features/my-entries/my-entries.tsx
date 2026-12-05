/**
 * Purpose: "My entries" at /my-entries (Sprint 12; route name confirmed with L-01): the connected wallet's totals,
 *          received (from its settlement events only) and waiting for payout (final amounts not yet sent), its rows,
 *          how far back its history was read, with "Read older transactions", and what is missing when a read fails.
 *          Everything is read from the chain in the browser; the read API only lists which campaigns exist now. A
 *          graduation campaign's row names its curve by its token's ticker (curve-names.tsx). Under the intro, the way
 *          to "My campaigns", which shares this page's reads and its named rows (`useNamedRows`), each with its token
 *          since Sprint 43 (icon, ticker, mint). A paid win's notification is the site-wide one (features/victory).
 *          Since 2026-11-14 the dashboard (dashboard.ts): filters, orders and the biggest win, never a loss; and the
 *          tabs to My campaigns and My wins (mine-tabs.tsx).
 * Version: 0.1.8 (Sprint 47: no demonstration as the biggest win; 0.1.7, 2026-11-14: the dashboard; 0.1.6, the win
 *          notification site-wide; 0.1.5, the Victory Screen's; 0.1.4, Sprint 43: the rows' tokens; 0.1.3, the fast read)
 * Sprint:  12 (site: my entries and campaign states); the sixth kind's site; 43; 47
 */
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { exactSol } from "@/features/campaign-page/copy-states";
import { usdcText } from "@/features/usdc/money";
import { TOKEN_KINDS, useCurveTokens } from "@/features/campaigns/curve-names";
import { sentenceOf } from "@/features/campaigns/sentence";
import { MINE } from "./copy";
import { arrangeRows, countsOf, type Filter, type Sort } from "./dashboard";
import { BestWinStat, DashboardBar } from "./dashboard-bar";
import { EntryRow } from "./entry-row";
import { MineTabs } from "./mine-tabs";
import type { Row } from "./model";
import { useMyEntries } from "./use-my-entries";
import { useBestWin } from "@/features/my-wins/demo-flags";

const NO_ROWS: Row[] = [];
const curvePool = (row: Row): string | null =>
  row.sentence && TOKEN_KINDS.includes(row.sentence.kind) ? (row.sentence.metricAccount ?? null) : null;

/**
 * The rows with each graduation campaign's sentence naming its curve, and its token once read (curve-names.tsx);
 * "My campaigns" uses it too.
 */
export function useNamedRows(rows: readonly Row[]): readonly Row[] {
  const { nameOf, tokenOf, unitOf } = useCurveTokens(rows.flatMap((row) => curvePool(row) ?? []));
  return useMemo(
    () =>
      rows.map((row) => {
        const pool = curvePool(row);
        return pool && row.sentence
          ? {
              ...row,
              title: sentenceOf({ ...row.sentence, accountName: nameOf(pool), poolUnit: unitOf(pool) }),
              token: tokenOf(pool),
            }
          : row;
      }),
    [rows, nameOf, tokenOf, unitOf],
  );
}

function Total(props: { label: string; lamports: bigint; testId: string; note: string; usdc?: boolean }) {
  return (
    <div className="pg-stat">
      <small>{props.label}</small>
      <b className="num" data-testid={props.testId}>
        {props.usdc ? `${usdcText(props.lamports)} USDC` : `${exactSol(props.lamports)} SOL`}
      </b>
      <span>{props.note}</span>
    </div>
  );
}

export function MyEntries() {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const { state, reload, readOlder, readingOlder } = useMyEntries(wallet);
  const rows = useNamedRows(state.status === "ready" ? state.summary.rows : NO_ROWS);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("latest");
  const counts = useMemo(() => countsOf(rows), [rows]);
  const shown = useMemo(() => arrangeRows(rows, filter, sort), [rows, filter, sort]);
  const best = useBestWin(rows);
  const head = (
    <header>
      <p className="t-kicker">{MINE.kicker}</p>
      <h1 className="t-title">{MINE.title}</h1>
      <p className="pg-lead">{MINE.intro}</p>
      <p className="m-0 mt-2 text-sm text-muted">
        {MINE.campaignsLead}{" "}
        <Link href="/my-campaigns" className="text-accent-soft hover:underline">
          {MINE.campaignsLink}
        </Link>
      </p>
      <div className="mt-5">
        <MineTabs />
      </div>
    </header>
  );
  if (!wallet || state.status === "idle")
    return (
      <div className="space-y-4">
        {head}
        <EmptyState title={MINE.connect} />
      </div>
    );
  if (state.status === "loading") {
    return (
      <div className="space-y-4" aria-busy="true">
        {head}
        <p className="m-0 text-sm text-muted">{MINE.loading}</p>
        <Skeleton className="h-24" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="space-y-4">
        {head}
        <EmptyState
          title={MINE.failed}
          action={
            <Button variant="secondary" onClick={reload}>
              {MINE.retry}
            </Button>
          }
        />
      </div>
    );
  }
  const { summary, history } = state;
  const read = history.seen.length + history.unread.length;
  return (
    <div className="pg">
      {head}
      {state.failed ? <p className="m-0 text-xs text-warn">{MINE.staleRead}</p> : null}
      <div
        className="pg-stats"
        data-perch="stats"
        data-perch-x="0.94"
        data-perch-size="0.8"
        data-perch-say="Counted to the lamport."
      >
        <Total label={MINE.received} lamports={summary.received} testId="received-total" note={MINE.receivedNote} />
        <Total label={MINE.waiting} lamports={summary.waiting} testId="waiting-total" note={MINE.waitingNote} />
        {summary.usdc.received + summary.usdc.waiting > 0n ? (
          <>
            <Total label={MINE.received} lamports={summary.usdc.received} testId="received-usdc" note={MINE.receivedNote} usdc />
            <Total label={MINE.waiting} lamports={summary.usdc.waiting} testId="waiting-usdc" note={MINE.waitingNote} usdc />
          </>
        ) : null}
        {best ? <BestWinStat best={best} /> : null}
      </div>
      {state.apiDown ? <p className="m-0 text-xs text-warn">{MINE.apiDown}</p> : null}
      {history.unread.length > 0 ? (
        <p className="m-0 text-xs text-warn">{MINE.unreadable(history.unread.length)}</p>
      ) : null}
      {!state.historyRead && !state.failed ? (
        <p className="m-0 text-xs text-muted" aria-live="polite">
          {MINE.readingHistory}
        </p>
      ) : null}
      {rows.length === 0 && !state.historyRead ? (
        <p className="m-0 text-sm text-muted">{MINE.loading}</p>
      ) : rows.length === 0 ? (
        <EmptyState title={MINE.empty}>
          <Link href="/" className="text-accent-soft hover:underline">
            {MINE.browse}
          </Link>
        </EmptyState>
      ) : (
        <div className="grid gap-3">
          <DashboardBar filter={filter} sort={sort} counts={counts} onFilter={setFilter} onSort={setSort} />
          {shown.length === 0 ? (
            <p className="m-0 text-sm text-muted">
              {MINE.noneHere}{" "}
              <button type="button" className="text-accent-soft hover:underline" onClick={() => setFilter("all")}>
                {MINE.showAll}
              </button>
            </p>
          ) : (
            <ul className="pg-entries">
              {shown.map((row) => (
                <EntryRow key={row.campaign} row={row} onChange={reload} />
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        {state.historyRead ? <span>{history.before ? MINE.coverage(read) : MINE.complete(read)}</span> : null}
        {state.historyRead && history.before ? (
          <Button variant="secondary" small disabled={readingOlder} onClick={readOlder}>
            {readingOlder ? MINE.readingOlder : MINE.older}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
