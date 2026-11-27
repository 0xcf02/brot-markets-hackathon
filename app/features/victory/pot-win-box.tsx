/**
 * Purpose: the connected wallet's paid win on a pot's page (Sprint 52, carried from 51: the dialog and the share image for a pot): the box
 *          "See your win" and the Victory Screen of the campaigns (./win-box.tsx), for this pot and this opening, only for the wallet's
 *          own win and never for a house demonstration (./pot-page-win.ts). Nothing is read, and nothing is drawn, before the config is
 *          read, off the cluster where the formats exist, while the pot's format is off, or with no wallet. Its reads wait out the relay's
 *          rate limit, as My entries' do, and none carries the wallet in a path or a query.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
"use client";

import { useEffect, useState } from "react";
import type { GlobalConfig } from "@brot/sdk/read";
import type { PotSummary } from "@brot/sdk/schemas";
import { useWallet } from "@solana/wallet-adapter-react";

import { RPC_URL } from "@/lib/config";
import { YOURS } from "@/features/campaign-page/copy-states";
import { patientRpc } from "@/features/my-entries/patient-rpc";
import { loadConfig } from "@/features/pot/load";
import { potPageWin } from "./pot-page-win";
import type { PotWinScreen } from "./pot-win-view";
import { WinBox } from "./win-box";

export function PotWinBox({ pot }: { pot: PotSummary }) {
  const { publicKey } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  const [found, setFound] = useState<{ wallet: string; screen: PotWinScreen } | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const stop = new AbortController();
    const reader = patientRpc(RPC_URL, stop.signal);
    loadConfig(reader)
      .catch((): GlobalConfig | null => null)
      .then((config) => potPageWin({ rpc: reader, wallet, config, pot }))
      .then(
        (screen) => live && setFound(screen ? { wallet, screen } : null),
        () => undefined,
      );
    return () => {
      live = false;
      stop.abort();
    };
  }, [wallet, pot]);
  if (!wallet || !found || found.wallet !== wallet) return null;
  const { screen } = found;
  return (
    <section aria-labelledby="pot-mine" className="panel space-y-2" data-testid="pot-win">
      <h2 id="pot-mine" className="panel-head">
        {YOURS.title}
      </h2>
      <WinBox
        address={screen.seenId}
        data={screen.campaign}
        wallet={wallet}
        win={screen.win}
        question={screen.question}
        page={screen.page}
        refine={screen.refine}
      />
    </section>
  );
}
