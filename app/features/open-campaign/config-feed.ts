/**
 * Purpose: the program's config as the creation box last read it (./reads.ts `readWorld`, every 15 s while its tab is
 *          visible), shared with kind 19's box on the same page (../cake-open), so that box adds no config read of its
 *          own and reads nothing at all while it is hidden (Sprint 48's fix round: the diff audit's M1, the
 *          coordinator's M2). A plain subscription for `useSyncExternalStore`, with no React import of its own: a
 *          server module imports ./reads.ts. Nothing is stored beyond the page.
 * Version: 0.1.1 (no React import)
 * Sprint:  48 (lane qw, the fix round)
 */
import type { GlobalConfig } from "@brot/sdk/read";

let last: GlobalConfig | null = null;
const listeners = new Set<() => void>();

/** The main box's read hands its config here. */
export function publishConfig(config: GlobalConfig | null): void {
  last = config;
  for (const listen of listeners) listen();
}

export const subscribeConfig = (listen: () => void) => {
  listeners.add(listen);
  return () => listeners.delete(listen);
};

/** The config the main box last read, `null` before its first read. */
export const sharedConfig = (): GlobalConfig | null => last;
