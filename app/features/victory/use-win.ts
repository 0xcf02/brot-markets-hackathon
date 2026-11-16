/**
 * Purpose: the campaign page's read of the wallet's settled entry (it replaces the payout panel's own settlement read):
 *          once the Entry is gone from a paid or void campaign, what came back, whether the wallet entered at all, and
 *          the win with what went in (read.ts). The read runs again each round until it settles, then holds. Its reads
 *          wait out the relay's rate limit (patient-rpc.ts), as My entries' do.
 * Version: 0.1.1 (patient reads)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
"use client";

import { useEffect, useState } from "react";

import { RPC_URL } from "@/lib/config";
import { patientRpc } from "@/features/my-entries/patient-rpc";
import type { PageData } from "@/features/campaign-page/load";
import type { StateView } from "@/features/campaign-page/states";
import { readEntryWin, type EntryRead } from "./read";

const NONE: EntryRead = { received: null, touched: false, win: null };

export function useEntryWin(data: PageData, wallet: string | null, state: StateView, round: number): EntryRead {
  const [found, setFound] = useState<EntryRead>(NONE);
  const look = wallet !== null && data.mine === null && (state.kind === "paid" || state.kind === "void");
  useEffect(() => {
    if (!look || !wallet) return;
    let live = true;
    const stop = new AbortController();
    readEntryWin(patientRpc(RPC_URL, stop.signal), data.address, wallet)
      .then((read) => live && setFound(read))
      .catch(() => undefined);
    return () => {
      live = false;
      stop.abort();
    };
  }, [look, wallet, data.address, round]);
  return look ? found : NONE;
}
