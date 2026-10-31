/**
 * Purpose: a USDC campaign's mint and the connected wallet's USDC account in it, read in the browser through the
 *          site's RPC (Sprint 37b), again after each landing; `null` while unread or absent. Read only for a USDC
 *          campaign, so a SOL page makes no extra call.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
import { useEffect, useState } from "react";
import type { Address } from "@solana/kit";
import type { TokenAccount } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { readCampaignMint, readUsdcAccount } from "./reads";

export function useUsdc(campaign: string, active: boolean, wallet: string | null, round: number) {
  const [mint, setMint] = useState<Address | null>(null);
  const [account, setAccount] = useState<{ read: boolean; value: TokenAccount | null }>({ read: false, value: null });
  useEffect(() => {
    if (!active) return;
    let live = true;
    readCampaignMint(rpc, campaign).then(
      (m) => live && setMint(m),
      () => live && setMint(null),
    );
    return () => {
      live = false;
    };
  }, [campaign, active]);
  useEffect(() => {
    if (!active || !wallet || !mint) return;
    let live = true;
    readUsdcAccount(rpc, wallet, mint).then(
      (value) => live && setAccount({ read: true, value }),
      () => live && setAccount({ read: false, value: null }),
    );
    return () => {
      live = false;
    };
  }, [active, wallet, mint, round]);
  return { mint, account: account.value, accountRead: account.read };
}
