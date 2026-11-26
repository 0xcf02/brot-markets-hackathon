/**
 * Purpose: an upgraded store's pots carry what a rebuild would give them (Sprint 51 fix round, lane qs; diff audit L1): the
 *          columns `review_ends_at` and `pending_fee` were added by `ALTER TABLE` and stay NULL on a pot that gets no later
 *          event, so a Sprint 50 pot in review or closed served `review_ends_at: null` ("before the result"), `books.pending`
 *          missed a finalized uncollected pot and `dump()` differed from a rebuilt file's. Once per file (a `meta` marker), at
 *          the writer's start, every pot address is projected again from the events the store already holds: no event is
 *          fetched, no table is rebuilt, nothing else changes. A file with no pots only gets the marker.
 *          Never stops the indexer's start (delta round, red team D13): a pot whose projection throws is rolled back alone (a
 *          savepoint), skipped and handed to `onSkip` (main.ts alerts it), and the marker is NOT written, so the next start
 *          tries again; the pots that project are done and the indexer goes on.
 * Version: 0.2.0 (the delta round; 0.1.0, the fix round)
 * Sprint:  51 (lane qs: the fix round, the delta round)
 */
import type { Cluster } from "@brot/sdk/read";

import type { Store } from "./db/store";
import { projectPot } from "./project-pot";

const MARKER = "pots_backfill_2"; // _2: the book_closes_at column joined the first two

/** Projects every pot again, once per file; returns how many pot addresses it did. */
export function backfillPots(
  store: Store,
  cluster: Cluster = "devnet",
  onSkip: (pot: string, error: unknown) => void = () => {},
  project: typeof projectPot = projectPot,
): number {
  if (store.db.query("SELECT 1 FROM meta WHERE key = ?").get(MARKER) !== null) return 0;
  const pots = (store.db.query("SELECT DISTINCT pot FROM pots").all() as { pot: string }[]).map((r) => r.pot);
  let skipped = 0;
  store.tx(() => {
    for (const pot of pots)
      try {
        store.tx(() => project(store, pot, cluster)); // a nested call is a savepoint: a throw undoes this pot's rows alone
      } catch (error) {
        skipped++;
        onSkip(pot, error);
      }
    if (skipped === 0) store.db.run("INSERT INTO meta (key, value) VALUES (?, 'sprint-51')", [MARKER]);
  });
  return pots.length;
}
