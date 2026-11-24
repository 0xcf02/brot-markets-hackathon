/**
 * Purpose: the program's config as the creation box last read it (./reads.ts `readWorld`, every 15 s while its tab is
 *          visible), shared with kind 19's box on the same page (../cake-open), so that box adds no config read of its
 *          own and reads nothing at all while it is hidden (Sprint 48's fix round: the diff audit's M1, the
 *          coordinator's M2). A plain subscription for `useSyncExternalStore`; nothing is stored beyond the page.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, the fix round)
 */
import { useSyncExternalStore } from "react";
import type { GlobalConfig } from "@brot/sdk/read";

let last: GlobalConfig | null = null;
const listeners = new Set<() => void>();

/** The main box's read hands its config here. */
export function publishConfig(config: GlobalConfig | null): void {
  last = config;
  for (const listen of listeners) listen();
}

const subscribe = (listen: () => void) => {
  listeners.add(listen);
  return () => listeners.delete(listen);
};

/** The config the main box last read, `null` before its first read. */
export const useSharedConfig = (): GlobalConfig | null =>
  useSyncExternalStore(
    subscribe,
    () => last,
    () => null,
  );
