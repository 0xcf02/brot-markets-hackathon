/**
 * Purpose: the connected wallet's paid win on a closed campaign's page. Once every payout went out the program closes
 *          the campaign, and its page shows what the indexer kept (closed-page.tsx), with no payout panel: this is that
 *          page's "Your entry", holding the Victory Screen's box, notification and `?win=1` (win-box.tsx). The win is
 *          read as on the live page (read.ts: the Entry address's history, in the browser), and shown only when its
 *          settlement falls inside this opening's life (find-wins.ts, `settledIn`). Its reads wait out the relay's rate
 *          limit (patient-rpc.ts), as My entries' do.
 * Version: 0.1.1 (patient reads)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { Receipt } from "lucide-react";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { RPC_URL } from "@/lib/config";
import { YOURS } from "@/features/campaign-page/copy-states";
import { patientRpc } from "@/features/my-entries/patient-rpc";
import { settledIn } from "./find-wins";
import { isWin, type Win } from "./model";
import { closedWinCampaignOf } from "./present";
import { readEntryWin } from "./read";
import { WinBox } from "./win-box";

type Props = { item: ClosedCampaign; wallet: string | null; question: string };

export function ClosedWin({ item, wallet, question }: Props) {
  const [found, setFound] = useState<{ wallet: string; win: Win } | null>(null);
  const data = useMemo(() => closedWinCampaignOf(item), [item]);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const stop = new AbortController();
    readEntryWin(patientRpc(RPC_URL, stop.signal), item.campaign, wallet).then(
      (read) => {
        const win = read.win && isWin(read.win) && settledIn(read.win, item) ? read.win : null;
        if (live) setFound(win ? { wallet, win } : null);
      },
      () => undefined,
    );
    return () => {
      live = false;
      stop.abort();
    };
  }, [item, wallet]);
  if (!wallet || !found || found.wallet !== wallet) return null;
  return (
    <section aria-labelledby="closed-mine" className="panel cp-mine space-y-2" data-testid="closed-win">
      <h2 id="closed-mine" className="panel-head">
        <Receipt className="size-[15px]" aria-hidden="true" />
        {YOURS.title}
      </h2>
      <WinBox address={item.campaign} data={data} wallet={wallet} win={found.win} question={question} />
    </section>
  );
}
