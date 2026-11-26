/**
 * Purpose: the pots on the home's list surfaces, in React (Sprint 50): the config first; while no pot format is on, nothing else
 *          is asked of the chain or the read API (./gate.ts, ./poll.ts); once one is, the open list and the closed list
 *          ("Answered recently"), with the chain's time, at once and every 15 seconds while the tab is visible. A list never shows
 *          a pot its own page would hide (its format on, its sources public for a public wallet), one whose format or sources the
 *          route could not name is not listed (`listedOf`), and one odd item never fails a list. Since Sprint 51 a wallet's own
 *          rows are not read here: they are built in the browser with the wallet in no URL (./use-own-pots.ts).
 * Version: 0.3.0 (Sprint 51: the wallet's rows moved to ./use-own-pots.ts; 0.2.0, the list's filter is `listedOf`; 0.1.0)
 * Sprint:  50 (lane qw); 51
 */
import { useCallback, useEffect, useState } from "react";

import { readChainTime, type GlobalConfig } from "@brot/sdk/read";
import type { PotSummary } from "@brot/sdk/schemas";

import { potApi } from "@/lib/api-pots";
import { rpc } from "@/lib/rpc";
import { potItemShown } from "./gate";
import { loadConfig } from "./load";
import { potReader, potReading } from "./poll";

export type PotLists = { open: PotSummary[]; recent: PotSummary[]; now: bigint };
const EMPTY: PotLists = { open: [], recent: [], now: 0n };

/** The items of a list that its own page would show to `wallet`, by the config; an item that cannot be named is dropped. */
export const listedOf = <T extends { names?: Parameters<typeof potItemShown>[1] }>(
  config: GlobalConfig | null | undefined,
  items: readonly T[],
  wallet: string | null | undefined,
): T[] => items.filter((item) => potItemShown(config, item.names, wallet));

/** The home's open and recently closed pots. */
export function usePotLists() {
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
    Promise.all([
      readChainTime(rpc),
      potApi.listPots({ closed: false, limit: 20 }),
      potApi.listPots({ closed: true, limit: 10 }),
    ])
      .then(([chain, open, recent]) => {
        setFailed(false);
        setLists({
          open: listedOf(config, open, null),
          recent: listedOf(config, recent, null),
          now: chain.unixTimestamp,
        });
      })
      .catch(() => setFailed(true));
  }, [config]);

  const reading = potReading(config);
  useEffect(() => {
    const reader = potReader(() => {
      if (document.visibilityState === "visible") read();
    });
    reader.set(reading);
    return () => reader.stop();
  }, [reading, read]);

  return { lists, failed, shown: reading };
}
