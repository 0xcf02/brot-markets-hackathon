/**
 * Purpose: the pots on the list surfaces, in React (Sprint 50): the config first; while no pot format is on, nothing else is
 *          asked of the chain or the read API (./gate.ts, ./poll.ts); once one is, the open list, the closed list ("Answered
 *          recently") or the connected wallet's own rows, with the chain's time, at once and every 15 seconds while the tab is
 *          visible. A list never shows a pot whose format its own page would hide, and one odd item never fails a list.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { useCallback, useEffect, useState } from "react";

import { Format, readChainTime, type GlobalConfig } from "@brot/sdk/read";
import type { PotSummary, PotWalletRow } from "@brot/sdk/schemas";

import { potApi } from "@/lib/api-pots";
import { rpc } from "@/lib/rpc";
import { potListed } from "./gate";
import { loadConfig } from "./load";
import { potReader, potReading } from "./poll";

export type PotLists = { open: PotSummary[]; recent: PotSummary[]; mine: PotWalletRow[]; now: bigint };
const EMPTY: PotLists = { open: [], recent: [], mine: [], now: 0n };

/** The format a list item names (`MultipleChoice`, `Ranges`); `null` when the route could not say. */
export const formatOf = (names: { format: string } | null | undefined): Format | null =>
  names ? ((Format as unknown as Record<string, Format>)[names.format] ?? null) : null;

/** What `which` of the lists to read: the home's two, or a wallet's own rows. */
export function usePotLists(which: "home" | "mine", wallet: string | null) {
  const [config, setConfig] = useState<GlobalConfig | null | undefined>(undefined);
  const [lists, setLists] = useState<PotLists>(EMPTY);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadConfig(rpc)
      .then((c) => live && setConfig(c))
      .catch(() => live && setConfig(null));
    return () => {
      live = false;
    };
  }, []);

  const read = useCallback(() => {
    if (!config) return;
    const listed = <T extends { names?: { format: string } | null }>(items: T[]) =>
      items.filter((item) => {
        const format = formatOf(item.names);
        return format === null || potListed(config, format);
      });
    Promise.all([
      readChainTime(rpc),
      which === "home" ? potApi.listPots({ closed: false, limit: 20 }) : Promise.resolve([] as PotSummary[]),
      which === "home" ? potApi.listPots({ closed: true, limit: 10 }) : Promise.resolve([] as PotSummary[]),
      which === "mine" && wallet ? potApi.getWalletPots(wallet, { limit: 50 }) : Promise.resolve([] as PotWalletRow[]),
    ])
      .then(([chain, open, recent, mine]) => {
        setFailed(false);
        setLists({ open: listed(open), recent: listed(recent), mine: listed(mine), now: chain.unixTimestamp });
      })
      .catch(() => setFailed(true));
  }, [config, which, wallet]);

  const reading = potReading(config) && (which === "home" || wallet !== null);
  useEffect(() => {
    const reader = potReader(() => {
      if (document.visibilityState === "visible") read();
    });
    reader.set(reading);
    return () => reader.stop();
  }, [reading, read]);

  return { lists, failed, shown: reading };
}
