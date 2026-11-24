/**
 * Purpose: what the indexer derives after each refresh from its finalized rows and one read of the live chain (Sprint
 *          08): the live campaign accounts and the chain's clock (live.ts), then the points (points.ts) and the
 *          home page's order (ranking.ts) at that clock. A failed live read leaves both as they were, and the ingest
 *          names the error; nothing derived here ever decides money (K-05). Since Sprint 46's fix round, the same live
 *          read cross-checks P-1's rebuilt byte against each account's byte 765 (p1-check.ts), for the alert.
 * Version: 0.2.0 (Sprint 46: the P-1 cross-check)
 * Sprint:  08 (indexer, API, relay and points); 46 (lane qs)
 */
import type { Partner } from "@brot/sdk/schemas";

import type { Store } from "./db/store";
import { openAddresses, type ReadLive } from "./live";
import { p1Mismatches, type P1Mismatch } from "./p1-check";
import { writePoints } from "./points";
import { writeRanking } from "./ranking";

export type OnP1Mismatch = (mismatch: P1Mismatch) => void;

/** Reads the live chain once, then rewrites the points and the ranking; returns the clock it ranked at. */
export async function refreshDerived(
  store: Store,
  readLive: ReadLive,
  partners: readonly Partner[],
  onP1Mismatch?: OnP1Mismatch,
): Promise<number> {
  const live = await readLive(openAddresses(store));
  writePoints(store, live);
  const now = Number(live.chain.unixTimestamp);
  writeRanking(store, partners, now);
  if (onP1Mismatch) for (const m of p1Mismatches(store, live.accounts)) onP1Mismatch(m);
  return now;
}
