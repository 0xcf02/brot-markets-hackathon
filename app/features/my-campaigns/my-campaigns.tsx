/**
 * Purpose: "My campaigns" at /my-campaigns, shown to every wallet and not only to creators: the page reads the
 *          connected wallet through "My entries"' own hook (the read API's list and the wallet's history, then the
 *          chain), keeps the campaigns it opened (model.ts), and decides by their number: none, the invitation
 *          (creator-empty.tsx); one or more, the creator's figures and lists (creator-dashboard.tsx). Without a wallet
 *          it asks for one and still shows the invitation, which needs none. A first read that fails says so and
 *          offers to try again, never the invitation; when only the read API's list fails, the page says so above
 *          what the wallet's history found. For the dashboard it also puts together the creator's moves (ledger.ts),
 *          the entries by time from the indexer (use-entries-by-time.ts), the all-time figures and the live estimate.
 *          Since 2026-11-14 the tabs to My entries and My wins under its head (my-entries/mine-tabs.tsx).
 * Version: 0.3.1 (the wallet's tabs; 0.3.0, the note while the history is read, the indexer's moves; 0.2.0, the periods; 0.1.0, the page)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { MINE } from "@/features/my-entries/copy";
import { MineTabs } from "@/features/my-entries/mine-tabs";
import type { Row } from "@/features/my-entries/model";
import { useNamedRows } from "@/features/my-entries/my-entries";
import { useMyEntries } from "@/features/my-entries/use-my-entries";
import { MC } from "./copy";
import { CreatorDashboard, type Extra } from "./creator-dashboard";
import { CreatorEmpty } from "./creator-empty";
import { movesOf } from "./ledger";
import { allTimeOf, creatorView, estimateOf, openedCount } from "./model";
import { usdcFigures } from "./usdc-figures";
import { useEntriesByTime } from "./use-entries-by-time";

const NO_ROWS: Row[] = [];

export function MyCampaigns() {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const { state, reload, readOlder, readingOlder } = useMyEntries(wallet);
  const ready = state.status === "ready" ? state : null;
  const rows = useNamedRows(ready ? ready.summary.rows : NO_ROWS);
  const view = useMemo(() => creatorView({ rows }), [rows]);
  // The stats and charts count SOL campaigns only: a USDC campaign's units are never added to lamports (FD 2026-10-31).
  const solRows = useMemo(() => rows.filter((r) => (r.money ?? "SOL") === "SOL"), [rows]);
  const solView = useMemo(() => creatorView({ rows: solRows }), [solRows]);
  const usdc = useMemo(() => usdcFigures(rows), [rows]);
  const timed = useEntriesByTime(solRows, wallet);
  const extra = useMemo((): Extra | null => {
    if (!ready || !wallet) return null;
    const indexed = timed.status === "ready" ? timed : null;
    const sol = new Set(solRows.map((r) => r.campaign));
    const events = ready.history.events.filter((e) => sol.has((e.data as { campaign?: string }).campaign ?? ""));
    const moves = movesOf(wallet, solRows, events, ready.paidAtClose, indexed);
    const { figures, uncounted } = allTimeOf(solView, moves, indexed?.byCampaign ?? null);
    const entries = timed.status === "ready" ? timed.entries : [];
    const partial = Boolean(ready.history.before);
    const periods = { inputs: { entries, moves }, now: ready.summary.now, all: figures, timed, partial };
    return { periods, uncounted, estimate: estimateOf(solView), share: solView, usdc };
  }, [ready, wallet, solRows, solView, timed, usdc]);

  const head = (
    <header>
      <p className="t-kicker">{MC.kicker}</p>
      <h1 className="t-title">{MC.title}</h1>
      <p className="pg-lead">{MC.intro}</p>
      <div className="mt-5">
        <MineTabs />
      </div>
    </header>
  );
  if (!wallet || state.status === "idle") {
    return (
      <div className="space-y-4">
        {head}
        <EmptyState title={MC.connect}>{MC.connectText}</EmptyState>
        <CreatorEmpty older={null} />
      </div>
    );
  }
  if (state.status === "loading") {
    return (
      <div className="space-y-4" aria-busy="true">
        {head}
        <p className="m-0 text-sm text-muted">{MC.loading}</p>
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
          title={MC.failed}
          action={
            <Button variant="secondary" onClick={reload}>
              {MC.retry}
            </Button>
          }
        />
      </div>
    );
  }

  const { history } = state;
  const read = history.seen.length + history.unread.length;
  const partial = Boolean(history.before);
  return (
    <div className="pg">
      {head}
      {state.failed ? <p className="m-0 text-xs text-warn">{MC.staleRead}</p> : null}
      {state.apiDown ? <p className="m-0 text-xs text-warn">{MC.apiDown}</p> : null}
      {!state.historyRead && !state.failed ? (
        <p className="m-0 text-xs text-muted" aria-live="polite">
          {MC.readingHistory}
        </p>
      ) : null}
      {openedCount(view) === 0 ? (
        <CreatorEmpty
          older={state.historyRead && partial ? { read, reading: readingOlder, onRead: readOlder } : null}
        />
      ) : (
        <>
          {extra ? <CreatorDashboard view={view} extra={extra} onChange={reload} /> : null}
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            {state.historyRead ? <span>{partial ? MINE.coverage(read) : MINE.complete(read)}</span> : null}
            {state.historyRead && partial ? (
              <Button variant="secondary" small disabled={readingOlder} onClick={readOlder}>
                {readingOlder ? MINE.readingOlder : MINE.older}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
