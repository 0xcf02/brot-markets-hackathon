/**
 * Purpose: "My wins" at /my-wins (Ronaldo, 2026-11-14: "uma aba My Wins onde o usuário tem todas as suas vitórias e dá
 *          para a tela de vitórias"): the connected wallet's paid wins, newest first, each card opening its campaign's
 *          Victory Screen; above them how many wins, the amount won per currency and the biggest win. It reads through
 *          "My entries"' own hook (the read API's list, the wallet's history, the chain, the closed campaigns named by
 *          the indexer), so going between the wallet's three pages (mine-tabs.tsx) reads only what is new. Like My
 *          entries, it says how far back the history was read and offers the older transactions.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { MINE } from "@/features/my-entries/copy";
import { BestWinStat } from "@/features/my-entries/dashboard-bar";
import { MineTabs } from "@/features/my-entries/mine-tabs";
import type { Row } from "@/features/my-entries/model";
import { useNamedRows } from "@/features/my-entries/my-entries";
import { useMyEntries } from "@/features/my-entries/use-my-entries";
import { exactOf, type Money } from "@/features/usdc/money";
import { WINS } from "./copy";
import { useDemoFlags } from "./demo-flags";
import { figuresOf, winsOf } from "./model";
import { WinCard } from "./win-card";

const NO_ROWS: Row[] = [];

function Stat(props: { label: string; value: string; note: string }) {
  return (
    <div className="pg-stat">
      <small>{props.label}</small>
      <b className="num">{props.value}</b>
      <span>{props.note}</span>
    </div>
  );
}

export function MyWins() {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const { state, reload, readOlder, readingOlder } = useMyEntries(wallet);
  const rows = useNamedRows(state.status === "ready" ? state.summary.rows : NO_ROWS);
  // Sprint 47: a house demonstration never appears, by its Cake's flag (./demo-flags.ts).
  const demos = useDemoFlags(rows);
  const wins = useMemo(() => winsOf(rows, demos), [rows, demos]);
  const figures = useMemo(() => figuresOf(rows, wins, demos), [rows, wins, demos]);

  const head = (
    <header className="space-y-4">
      <div>
        <p className="t-kicker">{WINS.kicker}</p>
        <h1 className="t-title">{WINS.title}</h1>
        <p className="pg-lead">{WINS.intro}</p>
      </div>
      <MineTabs />
    </header>
  );
  if (!wallet || state.status === "idle")
    return (
      <div className="space-y-4">
        {head}
        <EmptyState title={WINS.connect} />
      </div>
    );
  if (state.status === "loading")
    return (
      <div className="space-y-4" aria-busy="true">
        {head}
        <p className="m-0 text-sm text-muted">{WINS.loading}</p>
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    );
  if (state.status === "error")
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
  const { history } = state;
  const read = history.seen.length + history.unread.length;
  const won = (money: Money) => `${exactOf(figures.won[money], money)} ${money}`;
  return (
    <div className="pg">
      {head}
      {state.failed ? <p className="m-0 text-xs text-warn">{MINE.staleRead}</p> : null}
      {wins.length > 0 ? (
        <div className="pg-stats" data-mine="wins-stats">
          <Stat label={WINS.count} value={String(figures.count)} note={WINS.countNote} />
          {figures.won.SOL > 0n || figures.won.USDC === 0n ? (
            <Stat label={WINS.won} value={won("SOL")} note={WINS.wonNote} />
          ) : null}
          {figures.won.USDC > 0n ? <Stat label={WINS.won} value={won("USDC")} note={WINS.wonNote} /> : null}
          {figures.best ? <BestWinStat best={figures.best} /> : null}
        </div>
      ) : null}
      {history.unread.length > 0 ? (
        <p className="m-0 text-xs text-warn">{MINE.unreadable(history.unread.length)}</p>
      ) : null}
      {!state.historyRead && !state.failed ? (
        <p className="m-0 text-xs text-muted" aria-live="polite">
          {WINS.readingHistory}
        </p>
      ) : null}
      {wins.length === 0 && !state.historyRead ? (
        <p className="m-0 text-sm text-muted">{WINS.loading}</p>
      ) : wins.length === 0 ? (
        <EmptyState title={WINS.empty}>
          <p className="m-0">{WINS.emptyText}</p>
          <Link href="/" className="text-accent-soft hover:underline">
            {WINS.browse}
          </Link>
        </EmptyState>
      ) : (
        <ul className="pg-entries">
          {wins.map((win) => (
            <WinCard key={win.row.campaign} win={win} />
          ))}
        </ul>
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
