/**
 * Purpose: what a closed campaign's own page still shows the connected wallet (Sprint 37, lane s37c; lane s37b's open
 *          item 7): a USDC payout moved into the wallet's escrow (Sprint 29b) stays owed after the campaign closed, as
 *          My entries' row shows it (`app/features/usdc/escrow-lines.tsx`, found by the mints it may be in), with the
 *          release through the site's A-3 sheet. Hidden while the USDC switch is off, as every USDC screen is
 *          (`app/features/usdc/switches.ts`), and with no wallet connected; My entries keeps showing it either way.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
"use client";

import { useEffect, useState } from "react";
import { campaignAddress, type GlobalConfig } from "@brot/sdk/read";

import { UsdcOwedLines } from "@/features/usdc/escrow-lines";
import { usdcOn } from "@/features/usdc/switches";
import { useConfig } from "@/features/usdc/use-config";

/** Whether a closed campaign's page shows the wallet's USDC still owed: a wallet connected and the USDC switch on. */
export const closedOwedShown = (config: GlobalConfig | null, wallet: string | null): boolean =>
  wallet !== null && usdcOn(config);

/** The owed lines for `campaign`, or nothing while `closedOwedShown` says no. */
export function ClosedEscrowView(a: { config: GlobalConfig | null; campaign: string | null; wallet: string | null }) {
  const [round, setRound] = useState(0);
  if (a.campaign === null || a.wallet === null || !closedOwedShown(a.config, a.wallet)) return null;
  return (
    <div className="mx-auto w-full max-w-md px-4" data-testid="closed-escrow">
      <UsdcOwedLines
        campaign={a.campaign}
        wallet={a.wallet}
        owed={false}
        round={round}
        onSent={() => setRound((r) => r + 1)}
      />
    </div>
  );
}

/** The closed campaign at `id`: its address derived, the config read, then the view. */
export function ClosedEscrow({ id, wallet }: { id: bigint | null; wallet: string | null }) {
  const config = useConfig();
  const [campaign, setCampaign] = useState<string | null>(null);
  useEffect(() => {
    if (id === null) return;
    let live = true;
    campaignAddress(id).then(
      (at) => live && setCampaign(at),
      () => live && setCampaign(null),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return <ClosedEscrowView config={config} campaign={campaign} wallet={wallet} />;
}
