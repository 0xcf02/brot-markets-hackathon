/**
 * Purpose: the `points` table (Q7, the founder's answer 3a; Sprint 08): the SDK's own rule (`pointsTable`) over every
 *          stored event in chain order and what the live accounts say now (live.ts), the same inputs the read API's
 *          leaderboard uses, so both give each wallet the same points. Replaced whole in one transaction, with the
 *          slot it was computed at; a failed live read leaves the last table as it was (derived.ts). Volume never
 *          scores. Since Sprint 47, a house demonstration scores nothing and counts as no entry (cake-events.ts,
 *          QUESTION-FORMATS-SPEC 1.0.3 section 7.9), as on the read API's leaderboard. Since Sprint 50, a pot's point
 *          (pot-points.ts, section 7.6) is summed into the same table, by the same function the leaderboard calls.
 * Version: 0.1.3 (Sprint 50: the pot's point; 0.1.2, Sprint 47: house demonstrations left out; 0.1.1, the live read
 *          moved to derived.ts)
 * Sprint:  08 (indexer, API, relay and points); 47 (lane qs); 50
 */
import { pointsTable, type DecodedEvent } from "@brot/sdk/read";

import { withoutHouseDemos } from "./cake-events";
import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";
import type { Live } from "./live";
import { potContext } from "./pot-context";
import { potPointsRows, withPotPoints } from "./pot-points";

/** Every stored event in chain order: slot, then the listing's place, then the keys. */
export const chainEvents = (store: Store): DecodedEvent[] =>
  (
    store.db
      .query(`SELECT ${STORED_EVENT} FROM events ORDER BY slot, ord, ix_index, inner_index`)
      .all() as StoredEvent[]
  ).map(revive);

/** Recomputes the table from the events and the live accounts read for this refresh. */
export function writePoints(store: Store, live: Live): void {
  const events = chainEvents(store);
  const rows = withPotPoints(
    pointsTable(withoutHouseDemos(events), live.now),
    potPointsRows(events, potContext(store)),
  );
  const insert = store.db.prepare(
    "INSERT INTO points (wallet, points, entered, decided, updated_slot) VALUES (?, ?, ?, ?, ?)",
  );
  store.tx(() => {
    store.db.run("DELETE FROM points");
    for (const row of rows) insert.run(row.wallet, row.points, row.entered, row.decided, Number(live.chain.slot));
  });
}
