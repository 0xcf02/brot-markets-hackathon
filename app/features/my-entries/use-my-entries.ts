/**
 * Purpose: "My entries" data in React: the read API's campaign list (which campaigns exist now), the wallet's history
 *          from the chain (its events, one page at a time), then the campaigns and the wallet's entries from the chain
 *          (load.ts), turned into rows (model.ts). Read when the wallet connects, again after "Read older
 *          transactions" or a claim, and every 60 seconds while the tab is visible. The list is optional: without the
 *          API, the campaigns the history names are still read. Each read has its own client (patient-rpc.ts): a 429
 *          waits and tries again, the history is kept as soon as it is read so trying again continues from it, the
 *          60-second refresh never cuts a read short, and a read no longer wanted (another wallet, the page left) stops.
 *          The history read is also kept for the tab's life, by wallet: "My entries" and "My campaigns" share it, so
 *          going from one to the other reads only the transactions that are new. And the first read of a wallet comes
 *          in two steps (Ronaldo, 2026-10-20: "precisa ser quase instantâneo"): the campaigns that exist now and this
 *          wallet's accounts in them, about a second, shown at once with `historyRead: false`; then the history, which
 *          adds the settled entries, what was received and the closed campaigns, each named from the indexer once read
 *          (closed-rows.ts, 2026-11-14; the fast step uses only what this tab already read of them).
 * Version: 0.3.1 (2026-11-14: the closed campaigns named; 0.3.0, the fast first step; 0.2.2, the history shared by both pages; 0.2.1, the shares paid at close; 0.2.0,
 *          the reads wait out the RPC's rate limit; 0.1.0, Sprint 12)
 * Sprint:  12 (site: my entries and campaign states)
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api-client";
import { RPC_URL } from "@/lib/config";
import { EMPTY_HISTORY, readWalletHistory, type History } from "./history";
import { sharesPaidAtClose } from "./close-share";
import { closedAt, closedWanted } from "./closed-rows";
import { loadMyEntries } from "./load";
import { myEntries, type Summary } from "./model";
import { patientRpc } from "./patient-rpc";

export type MineState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      summary: Summary;
      history: History;
      /** The reserved 1% each closed campaign paid its creator with the close (close-share.ts), by campaign. */
      paidAtClose: ReadonlyMap<string, bigint>;
      /** False on the fast first step, before this wallet's history is read: received amounts and closed campaigns may
       *  still be missing. */
      historyRead: boolean;
      apiDown: boolean;
      failed: boolean;
    };

const REFRESH_MS = 60_000;
const PAGE = 100;
/** Each wallet's history read in this tab, newest use last; a few wallets at most. */
const READ = new Map<string, History>();
const WALLETS = 8;

const namedIn = (events: History["events"]) =>
  events.map((e) => (e.data as { campaign?: string }).campaign).filter(Boolean) as string[];

function keep(wallet: string, history: History) {
  READ.delete(wallet);
  READ.set(wallet, history);
  if (READ.size > WALLETS) READ.delete(READ.keys().next().value as string);
}

async function listed(): Promise<string[] | null> {
  try {
    const first = await api.listCampaigns({ limit: PAGE, offset: 0 });
    const all = first.campaigns.map((c) => c.address);
    for (let offset = all.length; offset < first.total; offset += PAGE) {
      all.push(...(await api.listCampaigns({ limit: PAGE, offset })).campaigns.map((c) => c.address));
    }
    return all;
  } catch {
    return null;
  }
}

type Done = Extract<MineState, { status: "ready" | "error" }>;

export function useMyEntries(wallet: string | null) {
  // Each result and history belongs to the wallet it was read for: another wallet starts from nothing.
  const [result, setResult] = useState<{ wallet: string; value: Done } | null>(null);
  const history = useRef<{ wallet: string | null; value: History }>({ wallet: null, value: EMPTY_HISTORY });
  const [round, setRound] = useState(0);
  const [older, setOlder] = useState(false);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  const readOlder = useCallback(() => setOlder(true), []);
  // Whether a read is under way: the timed refresh waits for it instead of starting over.
  const reading = useRef(false);
  // The wallet whose rows are on screen: its refreshes skip the fast first step.
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const stop = new AbortController();
    const rpc = patientRpc(RPC_URL, stop.signal);
    const prior = history.current.wallet === wallet ? history.current.value : (READ.get(wallet) ?? EMPTY_HISTORY);
    reading.current = true;
    (async () => {
      // First, fast: the campaigns that exist now and this wallet's accounts in them, with the history this tab read.
      let campaigns: string[] | null | undefined;
      if (shown.current !== wallet) {
        campaigns = await listed();
        if (campaigns) {
          const data = await loadMyEntries(rpc, wallet, [...campaigns, ...namedIn(prior.events)]);
          const known = await closedAt(closedWanted(data.campaigns, prior.events), true);
          if (!live) return;
          const summary = myEntries(wallet, data, prior.events, new Map(), prior.usdc, known);
          const value = { summary, history: prior, paidAtClose: new Map(), apiDown: false, failed: false };
          shown.current = wallet;
          setResult({ wallet, value: { status: "ready", ...value, historyRead: false } });
        }
      }
      // The newest page again (new settlements; only unread signatures are fetched), then one older page on request.
      const fresh = await readWalletHistory(rpc, wallet, prior, { newest: true });
      const read = older && fresh.before ? await readWalletHistory(rpc, wallet, fresh) : fresh;
      // Kept at once: when a later read fails, trying again starts from this history, not from nothing.
      if (live) {
        history.current = { wallet, value: read };
        keep(wallet, read);
      }
      if (campaigns === undefined) campaigns = await listed();
      const data = await loadMyEntries(rpc, wallet, [...(campaigns ?? []), ...namedIn(read.events)]);
      const paidAtClose = await sharesPaidAtClose(rpc, wallet, read.events);
      const closed = await closedAt(closedWanted(data.campaigns, read.events));
      if (!live) return;
      setOlder(false);
      const summary = myEntries(wallet, data, read.events, paidAtClose, read.usdc, closed);
      const value = { summary, history: read, paidAtClose, apiDown: campaigns === null, failed: false };
      shown.current = wallet;
      setResult({ wallet, value: { status: "ready", ...value, historyRead: true } });
    })()
      .catch(() => {
        if (!live) return;
        setOlder(false);
        setResult((last) =>
          last?.wallet === wallet && last.value.status === "ready"
            ? { wallet, value: { ...last.value, failed: true } }
            : { wallet, value: { status: "error" } },
        );
      })
      .finally(() => {
        if (live) reading.current = false;
      });
    return () => {
      live = false;
      reading.current = false;
      stop.abort();
    };
  }, [wallet, round, older]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !reading.current) reload();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  const state: MineState = !wallet
    ? { status: "idle" }
    : result?.wallet === wallet
      ? result.value
      : { status: "loading" };
  return { state, reload, readOlder, readingOlder: older };
}
