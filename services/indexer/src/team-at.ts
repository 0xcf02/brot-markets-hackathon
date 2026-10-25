/**
 * Purpose: the team keys and the house opener the indexer knows at one event (Sprint 23's scaffold review; Sprint 31):
 *          those of the last `ConfigChanged` stored before it in chain order (slot, then the listing's place, then the
 *          keys), as that event carries the whole config after each change; none before the first change
 *          (`admin_initialize_config` starts with no team and no roles). A campaign's row decides "opened by the team"
 *          from its creator against the team at its `CampaignOpened` (the SDK's `openedByTeam`): a team key's paid
 *          opening is recorded as `Paid` on-chain (spec 1.0 §3.3, §5.1) but is the team's, as it was in v1. An entry is
 *          the house's when its baker was a team key or the house opener at that entry (Sprint 31). The ingest keeps the
 *          chain's order, so a config change is stored before any later event is projected.
 * Version: 0.1.0 (Sprint 31: the house opener with the team, read once per projection, for the house entries)
 * Sprint:  23 (the scaffold's review round); 31 (indexer v3)
 */
import type { DecodedEvent } from "@brot/sdk/read";

import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";

/** An event's key, as the `events` table keys it. */
export type EventKey = { signature: string; ixIndex: number | bigint; innerIndex: number | bigint };

/** The config's keys in use at an event: the team and the house opener (null when unset, the zero address). */
export type KeysAt = { team: string[]; houseOpener: string | null };

/** A place in the chain: (slot, the listing's place, the instruction, the inner instruction). */
export type Place = readonly [number, number, number, number];
export type Timeline = readonly { place: Place; keys: KeysAt }[];

const ZERO = "11111111111111111111111111111111";
const NONE: KeysAt = { team: [], houseOpener: null };

function keysOf(event: DecodedEvent): KeysAt {
  if (event.name !== "ConfigChanged") return NONE;
  const opener = String(event.data.roles.houseOpener);
  return {
    team: event.data.team.slice(0, event.data.teamLen).map(String),
    houseOpener: opener === ZERO ? null : opener,
  };
}

const earlier = (a: Place, b: Place) => {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

/** Every `ConfigChanged` with the keys it left, in chain order, read once per projection. */
export function configTimeline(store: Store): Timeline {
  const rows = store.db
    .query(
      `SELECT ${STORED_EVENT}, ord FROM events WHERE name = 'ConfigChanged' ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all() as (StoredEvent & { ord: number })[];
  return rows.map((row) => ({
    place: [row.slot, row.ord, row.ix_index, row.inner_index] as Place,
    keys: keysOf(revive(row)),
  }));
}

/** The keys in use just before `at`. */
export function keysBefore(timeline: Timeline, at: Place): KeysAt {
  let found = NONE;
  for (const step of timeline) {
    if (!earlier(step.place, at)) break;
    found = step.keys;
  }
  return found;
}

/** The place of a stored event, by its key; null for one the file does not hold. */
export function placeOf(store: Store, at: EventKey): Place | null {
  const row = store.db
    .query("SELECT slot, ord FROM events WHERE signature = ? AND ix_index = ? AND inner_index = ?")
    .get(at.signature, Number(at.ixIndex), Number(at.innerIndex)) as { slot: number; ord: number } | null;
  return row ? [row.slot, row.ord, Number(at.ixIndex), Number(at.innerIndex)] : null;
}

/** The keys in use after the last `ConfigChanged` stored before the event `at`; none before any. */
export function keysAt(store: Store, at: EventKey): KeysAt {
  const place = placeOf(store, at);
  return place === null ? NONE : keysBefore(configTimeline(store), place);
}

/** The team in use after the last `ConfigChanged` stored before the event `at`; empty before any. */
export const teamAt = (store: Store, at: EventKey): string[] => keysAt(store, at).team;

/** Whether `wallet` held a house key (a team key or the house opener) under `keys`. */
export const isHouseKey = (keys: KeysAt, wallet: string): boolean =>
  keys.team.includes(wallet) || keys.houseOpener === wallet;
