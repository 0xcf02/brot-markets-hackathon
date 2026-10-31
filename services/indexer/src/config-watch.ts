/**
 * Purpose: what the indexer's config alerts share (switch-alerts.ts, voucher-alerts.ts; Sprint 37 lane s37c's fix
 *          round): the stored events they read, in chain order, and which of them are new. An event the file held when
 *          the watch started is history and never alerts, so a restart repeats nothing; on a new or rebuilt file (no
 *          event at all when the watch starts), the first sync replays the whole history, so only events whose block
 *          time is at most `graceMs` (15 minutes) older than the watch's start are judged: a past flip is never raised
 *          again. Each event is judged once.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import type { DecodedEvent } from "@brot/sdk/read";

import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";
import { NO_SWITCHES, type Switches } from "./switch-diff";

export type Row = StoredEvent & { ord: number };
export const keyOf = (r: Row) => `${r.signature}:${r.ix_index}:${r.inner_index}`;
export const GRACE_MS = 15 * 60_000;

/** The stored events of `names`, in chain order (slot, the listing's place, the instruction, the inner one). */
export function rowsOf(store: Store, names: readonly string[]) {
  const query = store.db.query(
    `SELECT ${STORED_EVENT}, ord FROM events WHERE name IN (${names.map(() => "?").join(", ")})
     ORDER BY slot, ord, ix_index, inner_index`,
  );
  return () => query.all(...names) as Row[];
}

/** A judge of new events (module documentation): `isNew(row)` is true once for an event the watch should judge. */
export function newEvents(store: Store, initial: Row[], o: { now?: () => number; graceMs?: number } = {}) {
  const seen = new Set(initial.map(keyOf));
  const fresh = (store.db.query("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n === 0;
  const since = Math.floor(((o.now ?? Date.now)() - (o.graceMs ?? GRACE_MS)) / 1000);
  return (row: Row): boolean => {
    const key = keyOf(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return !fresh || (row.block_time ?? 0) >= since;
  };
}

/** The switches a config event leaves: `ConfigInitialized` and `ConfigChanged` carry them whole; other events none. */
export function switchesOf(event: DecodedEvent): Switches | null {
  if (event.name !== "ConfigChanged" && event.name !== "ConfigInitialized") return null;
  return { kindsEnabled: event.data.switches.kindsEnabled, featuresEnabled: event.data.switches.featuresEnabled };
}

export { NO_SWITCHES, revive };
