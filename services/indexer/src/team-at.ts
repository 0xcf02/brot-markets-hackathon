/**
 * Purpose: the team keys the indexer knows at one event (Sprint 23's scaffold review): the team of the last
 *          `ConfigChanged` stored before it in chain order (slot, then the listing's place, then the keys), as that
 *          event carries the whole team after each change; none before the first change (`admin_initialize_config`
 *          starts with no team). A campaign's row decides "opened by the team" from its creator against this team at
 *          its `CampaignOpened` (the SDK's `openedByTeam`): a team key's paid opening is recorded as `Paid` on-chain
 *          (spec 1.0 §3.3, §5.1) but is the team's, as it was in v1. The ingest keeps the chain's order, so a config
 *          change is stored before any later opening is projected.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold's review round)
 */
import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";

/** An event's key, as the `events` table keys it. */
export type EventKey = { signature: string; ixIndex: number | bigint; innerIndex: number | bigint };

/** The team in use after the last `ConfigChanged` stored before the event `at`; empty before any. */
export function teamAt(store: Store, at: EventKey): string[] {
  const row = store.db
    .query(
      `SELECT ${STORED_EVENT} FROM events
       WHERE name = 'ConfigChanged'
         AND (slot, ord, ix_index, inner_index) <
           (SELECT slot, ord, ix_index, inner_index FROM events WHERE signature = ? AND ix_index = ? AND inner_index = ?)
       ORDER BY slot DESC, ord DESC, ix_index DESC, inner_index DESC LIMIT 1`,
    )
    .get(at.signature, Number(at.ixIndex), Number(at.innerIndex)) as StoredEvent | null;
  if (!row) return [];
  const event = revive(row);
  if (event.name !== "ConfigChanged") return [];
  return event.data.team.slice(0, event.data.teamLen).map(String);
}
