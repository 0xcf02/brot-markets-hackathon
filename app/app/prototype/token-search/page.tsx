/**
 * Purpose: /prototype/token-search (Sprint 43 §7.4, prototype): the token slot of a pool-price opening, alone, over a
 *          captured sample of Raydium CPMM pools, so the founders can try the search before the list is built from the
 *          chain. A development page: a production build answers 404 unless BROT_PROTOTYPES=on, which no public site's
 *          build config sets since the security hardening (features/token-search/prototype-gate.ts).
 * Version: 0.1.1 (prototype; the gate in its own file, off on v5)
 * Sprint:  43 (finding a token by its ticker), prototype; security hardening, 2026-11-17
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { PROTOTYPE } from "@/features/token-search/copy";
import { feedAssets } from "@/features/token-search/feeds";
import { tokensOf } from "@/features/token-search/model";
import { prototypesShown } from "@/features/token-search/prototype-gate";
import sample from "@/features/token-search/sample-pools.json";
import { TokenSearch } from "@/features/token-search/token-search";

export const metadata: Metadata = { title: "Token search · prototype", robots: { index: false } };

type Sample = { captured: string; capturedAt: number; rows: Parameters<typeof tokensOf>[0] };

export default function Page() {
  if (!prototypesShown()) notFound();
  const { captured, capturedAt, rows } = sample as unknown as Sample;
  const feeds = feedAssets();
  const tokens = tokensOf(
    rows,
    feeds.map((f) => f.ticker),
  );
  return (
    <section className="ts-page py-2">
      <header className="op-head">
        <h1 className="op-h">{PROTOTYPE.title}</h1>
        <p className="op-lede">{PROTOTYPE.lede}</p>
      </header>
      <Notice tone="info">
        {PROTOTYPE.sample(captured, rows.length)} {PROTOTYPE.feeds(feeds.length)} {PROTOTYPE.mainnet}
      </Notice>
      <Card className="p-4">
        {/* "New" is counted from the capture, so the sample stays coherent as it ages. */}
        <TokenSearch tokens={tokens} feeds={feeds} now={capturedAt} />
      </Card>
    </section>
  );
}
