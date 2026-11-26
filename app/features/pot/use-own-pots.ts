/**
 * Purpose: a wallet's own pot rows in React (Sprint 51): the pots' "My entries" and "My wins", with the wallet in no URL. The
 *          config first (nothing is read while no pot format is on, ./gate.ts, ./poll.ts); then, at once and every minute while
 *          the tab is in view, the wallet-free lists, the wallet's `PotEntry` accounts over RPC and its settled entries from the
 *          history this tab keeps (../my-entries/kept-history.ts: the campaigns' pages read the same one, so a page that shows
 *          both reads it once). Each read has its own patient client (../my-entries/patient-rpc.ts) that stops when the wallet
 *          changes. A row the page would not show the wallet (its format off, its source not public) is not listed (`listedOf`).
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { useCallback, useEffect, useState } from "react";

import type { GlobalConfig } from "@brot/sdk/read";
import type { PotWalletRow } from "@brot/sdk/schemas";

import { patientRpc } from "@/features/my-entries/patient-rpc";
import { EMPTY_HISTORY } from "@/features/my-entries/history";
import { keepHistory, keptHistory, readOnce } from "@/features/my-entries/kept-history";
import { potApi } from "@/lib/api-pots";
import { RPC_URL } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { loadConfig } from "./load";
import { readOwnPots } from "./own-reads";
import { potItemShown } from "./gate";
import { potReader, potReading } from "./poll";
import { listedOf } from "./use-pot-lists";

const EVERY_MS = 60_000;

/** The connected wallet's own pot rows, newest settled last; `shown` is whether any pot format is on and a wallet is connected. */
export function useOwnPots(wallet: string | null) {
  const [config, setConfig] = useState<GlobalConfig | null | undefined>(undefined);
  const [result, setResult] = useState<{
    wallet: string;
    rows: PotWalletRow[];
    now: bigint;
    truncated: boolean;
  } | null>(null);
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

  const reading = potReading(config) && wallet !== null;
  const read = useCallback(
    (signal: AbortSignal, live: () => boolean) => {
      if (!config || !wallet) return;
      const client = patientRpc(RPC_URL, signal);
      (async () => {
        // The tab's history of this wallet, its newest page again (only unread transactions are fetched).
        const history = await readOnce(client, wallet, keptHistory(wallet) ?? EMPTY_HISTORY, { newest: true });
        keepHistory(wallet, history);
        // A pot the page would not show this wallet is filtered BEFORE the chain read: its `PotEntry` accounts are never asked.
        const got = await readOwnPots({
          rpc: client,
          api: potApi,
          wallet,
          events: history.pots ?? [],
          shown: (s) => potItemShown(config, s.names, wallet),
        });
        if (!live()) return;
        setFailed(false);
        setResult({ wallet, rows: listedOf(config, got.rows, wallet), now: got.now, truncated: got.truncated });
      })().catch(() => live() && setFailed(true));
    },
    [config, wallet],
  );

  useEffect(() => {
    if (!reading) return;
    const stop = new AbortController();
    let alive = true;
    const reader = potReader(
      () => {
        if (document.visibilityState === "visible") read(stop.signal, () => alive);
      },
      undefined,
      EVERY_MS,
    );
    reader.set(true);
    return () => {
      alive = false;
      stop.abort();
      reader.stop();
    };
  }, [reading, read]);

  const mine = result && result.wallet === wallet ? result : null;
  return { rows: mine?.rows ?? [], now: mine?.now ?? 0n, failed, shown: reading, truncated: mine?.truncated ?? false };
}
