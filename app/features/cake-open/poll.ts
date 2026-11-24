/**
 * Purpose: when kind 19's creation box reads the chain (Sprint 48's fix round: the diff audit's M1, the coordinator's
 *          M2, the red team's H1): only while the box is open (devnet, bit 19 on, kind 19 public or the house opener's
 *          wallet: ./reads.ts `cakeBoxOpen`) and only while the opener edits (the idle step: once a question is prepared,
 *          nothing it shows may move). Then the Clock and the EpochSchedule at once and every 15 seconds while the tab
 *          is visible; otherwise nothing. Pure, its timers injected, so a test drives it with fake ones.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, the fix round)
 */
import type { GlobalConfig } from "@brot/sdk/read";

import { cakeBoxOpen } from "./reads";

export const CAKE_REFRESH_MS = 15_000;

/** The box reads the chain: open, and on its idle step. */
export const cakeReading = (config: GlobalConfig | null, wallet: string | null, frozen: boolean): boolean =>
  !frozen && cakeBoxOpen(config, wallet);

export type Timers = { every: (run: () => void, ms: number) => unknown; clear: (handle: unknown) => void };

const REAL: Timers = {
  every: (run, ms) => setInterval(run, ms),
  clear: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/** A reader that reads at once and every `ms` while it is on, and not at all while it is off. */
export function cakeReader(read: () => void, timers: Timers = REAL, ms = CAKE_REFRESH_MS) {
  let handle: unknown = null;
  const set = (on: boolean) => {
    if (on && handle === null) {
      read();
      handle = timers.every(read, ms);
    } else if (!on && handle !== null) {
      timers.clear(handle);
      handle = null;
    }
  };
  return { set, stop: () => set(false) };
}
