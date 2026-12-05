/**
 * Purpose: a pot's page data in React (Sprint 50): the config first; while no pot format is on, nothing else is read and
 *          the page says it is not open here (./gate.ts, ./poll.ts); once one is, the pot, its Cake, the clock and the
 *          wallet's entries at once and every 15 seconds while the tab is visible, and again after an entry lands. A failed
 *          read keeps the last good one on screen, marked as failed. Since Sprint 51 a pot whose account is gone is read
 *          from the read API's route (./closed-load.ts) and shown as closed, once: a closed pot does not change, so its
 *          timer reads nothing more (until the address, the wallet or the opening changes); `?opening=` names the opening
 *          to show when its address has been asked again since.
 * Version: 0.2.0 (Sprint 51: the closed page; 0.1.0)
 * Sprint:  50 (lane qw); 51
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { GlobalConfig } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { loadClosed, type ClosedData } from "./closed-load";
import { loadConfig, loadPot, type PotData } from "./load";
import { potReader, potReading } from "./poll";

export type PotState =
  | { status: "waiting" }
  | { status: "hidden" }
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error" }
  | { status: "closed"; data: ClosedData }
  | { status: "ready"; data: PotData; failed: boolean };

export function usePot(at: string, wallet: string | null, opening?: number) {
  const [config, setConfig] = useState<GlobalConfig | null | undefined>(undefined);
  const [read_, setRead] = useState<PotState>({ status: "loading" });
  // The key of the closed pot already read: the route is the same on every later reading, so a timer reads nothing more.
  const closed = useRef<string | null>(null);
  const key = `${at}|${wallet ?? ""}|${opening ?? ""}`;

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
    if (!config || !at || closed.current === key) return;
    (async () => {
      // An opening named in the link that has closed is shown from the route, whatever the address holds now.
      if (opening !== undefined) {
        const named = await loadClosed(rpc, config, at, wallet, opening);
        if (named.kind !== "missing") return named;
      }
      const live = await loadPot(rpc, config, at, wallet);
      if (live.kind !== "missing") return live;
      return opening === undefined ? await loadClosed(rpc, config, at, wallet) : live;
    })()
      .then((r) => {
        closed.current = r.kind === "closed" ? key : null;
        setRead(
          r.kind === "ready"
            ? { status: "ready", data: r.data, failed: false }
            : r.kind === "closed"
              ? { status: "closed", data: r.data }
              : { status: r.kind === "hidden" ? "hidden" : "missing" },
        );
      })
      .catch(() => setRead((last) => (last.status === "ready" ? { ...last, failed: true } : { status: "error" })));
  }, [config, at, wallet, opening, key]);

  const reading = potReading(config);
  useEffect(() => {
    // A reader that is off reads nothing and holds no timer; one that is on reads at once and every 15 seconds.
    const reader = potReader(() => {
      if (document.visibilityState === "visible") read();
    });
    reader.set(reading);
    return () => reader.stop();
  }, [reading, read]);

  // Derived, never stored: no config yet is "waiting", a config with every pot format off is "hidden" (nothing was read).
  const state: PotState = config === undefined ? { status: "waiting" } : !reading ? { status: "hidden" } : read_;
  return { state, reload: read };
}
