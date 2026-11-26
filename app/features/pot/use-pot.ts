/**
 * Purpose: a pot's page data in React (Sprint 50): the config first; while no pot format is on, nothing else is read and
 *          the page says it is not open here (./gate.ts, ./poll.ts); once one is, the pot, its Cake, the clock and the
 *          wallet's entries at once and every 15 seconds while the tab is visible, and again after an entry lands. A failed
 *          read keeps the last good one on screen, marked as failed.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { useCallback, useEffect, useState } from "react";

import type { GlobalConfig } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { loadConfig, loadPot, type PotData } from "./load";
import { potReader, potReading } from "./poll";

export type PotState =
  | { status: "waiting" }
  | { status: "hidden" }
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error" }
  | { status: "ready"; data: PotData; failed: boolean };

export function usePot(at: string, wallet: string | null) {
  const [config, setConfig] = useState<GlobalConfig | null | undefined>(undefined);
  const [read_, setRead] = useState<PotState>({ status: "loading" });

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
    if (!config || !at) return;
    loadPot(rpc, config, at, wallet)
      .then((r) =>
        setRead(
          r.kind === "ready"
            ? { status: "ready", data: r.data, failed: false }
            : { status: r.kind === "hidden" ? "hidden" : "missing" },
        ),
      )
      .catch(() => setRead((last) => (last.status === "ready" ? { ...last, failed: true } : { status: "error" })));
  }, [config, at, wallet]);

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
