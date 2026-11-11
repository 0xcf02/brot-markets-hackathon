/**
 * Purpose: the site's two lists' own limits in brot-rpc (Sprint 36 lane s36f1's fix round; red team M2, diff audit
 *          I-1): a `getProgramAccounts` scans the program's accounts at the provider, so beyond the generic per-IP bucket
 *          and the daily budget each list that misses the short cache (program-accounts.ts, `LIST_CACHE_MS`) also takes
 *          one token from a bucket of its client and one from a bucket every client shares (20 a second, 60 at once).
 *          The client's bucket fits a person's browsing since fix lane s36f2 (the Phase 4 re-run, where one list every
 *          2 s with five at once refused a baker's voucher list): a campaign page reads two lists and a person may open
 *          five campaigns in a few seconds, so ten at once, then one a second (a campaign page every 2 s) [PROP]; the
 *          site tries a refused list again (app/features/campaign-page/list-retry.ts). Both rates stay [PROP] until the
 *          provider's limits for this method are measured (TP C32). Keys are the clients' bucket keys (limits.ts,
 *          `clientKey`), kept in memory and swept as the other buckets are; nothing is logged.
 * Version: 0.2.0 (fix lane s36f2: the client's bucket 1 a second, 10 at once [PROP]; 0.1.0, lane s36f1)
 * Sprint:  36 (pre-beta verification), fix lanes s36f1 and s36f2
 */
import { createLimiter, type Limiter } from "./limits";

/** [PROP] (fix lane s36f2): ten lists at once (five campaign pages of two lists), then one a second. */
export const LIST_PER_CLIENT = { ratePerSecond: 1, burst: 10 } as const;
export const LIST_GLOBAL = { ratePerSecond: 20, burst: 60 } as const;
const EVERYONE = "*";

export type ListGate = { take(client: string): boolean; size(): number; sweep(): void };

export function createListGate(now: () => number): ListGate {
  const perClient: Limiter = createLimiter({ ...LIST_PER_CLIENT, now });
  const global: Limiter = createLimiter({ ...LIST_GLOBAL, now });
  return {
    // The client's token first, so one client's flood never spends the shared bucket.
    take: (client) => perClient.take(client, 1) && global.take(EVERYONE, 1),
    size: () => perClient.size(),
    sweep: () => (perClient.sweep(), global.sweep()),
  };
}
