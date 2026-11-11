/**
 * Purpose: what a closed campaign's own page still shows the connected wallet (Sprint 37, lane s37c; lane s37b's open
 *          item 7): a USDC payout moved into the wallet's escrow (Sprint 29b) stays owed after the campaign closed, as
 *          My entries' row shows it (`app/features/usdc/escrow-lines.tsx`, found by the mints it may be in), with the
 *          release through the site's A-3 sheet. Shown whatever the USDC switch says [FD 2026-10-31, Ronaldo: owed USDC
 *          is always shown; the fix round]: a switch stops new uses, never what is owed. The lines render only when an
 *          escrow (or a payout held for a missing account) exists, and only for a connected wallet.
 * Version: 0.2.0 (the fix round: no longer hidden while USDC is off)
 * Sprint:  37 (V1 switch-on), lane s37c
 */
"use client";

import { createElement, useEffect, useState, type ReactElement } from "react";
import { campaignAddress } from "@brot/sdk/read";

import { UsdcOwedLines } from "@/features/usdc/escrow-lines";

/** Whether a closed campaign's page looks for the wallet's USDC still owed: a wallet connected, whatever the switch. */
export const closedOwedShown = (wallet: string | null): boolean => wallet !== null;

/** The owed lines for `campaign` (they render nothing without an escrow), or nothing without a wallet. */
export function ClosedEscrowView(a: {
  campaign: string | null;
  wallet: string | null;
  round: number;
  onSent: () => void;
}): ReactElement | null {
  if (a.campaign === null || a.wallet === null || !closedOwedShown(a.wallet)) return null;
  const props = { campaign: a.campaign, wallet: a.wallet, owed: false, round: a.round, onSent: a.onSent };
  return createElement(UsdcOwedLines, props);
}

/** The closed campaign at `id`: its address derived, then the view. */
export function ClosedEscrow({ id, wallet }: { id: bigint | null; wallet: string | null }) {
  const [campaign, setCampaign] = useState<string | null>(null);
  const [round, setRound] = useState(0);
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
  return (
    <div className="mx-auto w-full max-w-md px-4">
      <ClosedEscrowView campaign={campaign} wallet={wallet} round={round} onSent={() => setRound((r) => r + 1)} />
    </div>
  );
}
