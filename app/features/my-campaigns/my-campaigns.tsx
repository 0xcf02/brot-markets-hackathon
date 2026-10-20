/**
 * Purpose: "My campaigns" at /my-campaigns, shown to every wallet and not only to creators: the page reads the
 *          connected wallet through "My entries"' own hook (the read API's list and the wallet's history, then the
 *          chain), keeps the campaigns it opened (model.ts), and decides by their number: none, the invitation
 *          (creator-empty.tsx); one or more, the creator's figures and lists (creator-dashboard.tsx). Without a wallet
 *          it asks for one and still shows the invitation, which needs none. A first read that fails says so and
 *          offers to try again, never the invitation; when only the read API's list fails, the page says so above
 *          what the wallet's history found.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { MINE } from "@/features/my-entries/copy";
import type { Row } from "@/features/my-entries/model";
import { useNamedRows } from "@/features/my-entries/my-entries";
import { useMyEntries } from "@/features/my-entries/use-my-entries";
import { MC } from "./copy";
import { CreatorDashboard } from "./creator-dashboard";
import { CreatorEmpty } from "./creator-empty";
import { creatorView, openedCount } from "./model";

const NO_ROWS: Row[] = [];

export function MyCampaigns() {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const { state, reload, readOlder, readingOlder } = useMyEntries(wallet);
  const rows = useNamedRows(state.status === "ready" ? state.summary.rows : NO_ROWS);
  const view = useMemo(() => creatorView({ rows }), [rows]);

  const head = (
    <header>
      <p className="t-kicker">{MC.kicker}</p>
      <h1 className="t-title">{MC.title}</h1>
      <p className="pg-lead">{MC.intro}</p>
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
      {openedCount(view) === 0 ? (
        <CreatorEmpty older={partial ? { read, reading: readingOlder, onRead: readOlder } : null} />
      ) : (
        <>
          <CreatorDashboard view={view} onChange={reload} />
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            <span>{partial ? MINE.coverage(read) : MINE.complete(read)}</span>
            {partial ? (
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
