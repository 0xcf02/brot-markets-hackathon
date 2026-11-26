/**
 * Purpose: when a pot's page, its lists and its creation box read the chain (Sprint 50: "everything hidden while off"):
 *          only while a pot format is on in the config the page already read (./gate.ts `potSurfaceOpen`: the devnet build,
 *          the config read, the formats section set, at least one of F4 and F5 on). Then the pot, its Cake and the chain's
 *          clock at once and every 15 seconds while the tab is visible; otherwise nothing, and no timer. Pure, its timers
 *          injected, so a test drives it with fake ones.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import type { GlobalConfig } from "@brot/sdk/read";

import { potSurfaceOpen } from "./gate";

export const POT_REFRESH_MS = 15_000;

/** The surface reads the chain: its pot formats are on, and nothing froze it (a prepared question stands still). */
export const potReading = (config: GlobalConfig | null | undefined, frozen = false): boolean =>
  !frozen && potSurfaceOpen(config);

export type Timers = { every: (run: () => void, ms: number) => unknown; clear: (handle: unknown) => void };

const REAL: Timers = {
  every: (run, ms) => setInterval(run, ms),
  clear: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
};

/** A reader that reads at once and every `ms` while it is on, and not at all while it is off. */
export function potReader(read: () => void, timers: Timers = REAL, ms = POT_REFRESH_MS) {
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
