/**
 * Purpose: what a kind 19 list item remembers between reads (Sprint 49's fix round, lane qs; red team M2): the place of
 *          an opening's `CampaignOpened` and the names its `CakeCreated` gives, each immutable once stored (an event
 *          never changes, and its kept `cake_create` is written in the same transaction), so the hash that checks a
 *          Cake's content is rebuilt once per creation event and not on every list call. One cache per `Store` (a
 *          second file with the same signatures never shares it), each a map bounded to `CACHE_MAX` entries that drops
 *          its oldest first. Nothing that was not found is kept: a lagging file may land the event later.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import type { Store } from "../db/store";
import type { Place } from "../team-at";
import type { CakeItemFields } from "./cake-names";

/** Most entries a map keeps: a full openings page (1,000) several times over, ~1 KB each at the widest. */
export const CACHE_MAX = 10_000;

export type BoundedMap<V> = {
  get(key: string): V | undefined;
  set(key: string, value: V): void;
  readonly size: number;
};

/** A map of at most `max` entries that drops the oldest one to take a new key. */
export function boundedMap<V>(max: number): BoundedMap<V> {
  const map = new Map<string, V>();
  return {
    get: (key) => map.get(key),
    set(key, value) {
      if (!map.has(key) && map.size >= max) map.delete(map.keys().next().value as string);
      map.set(key, value);
    },
    get size() {
      return map.size;
    },
  };
}

/** What one `CakeCreated` gives a list item: the campaign it names, and the item's fields. */
export type CreatedNames = { owner: string; fields: CakeItemFields };
type Caches = { places: BoundedMap<Place>; names: BoundedMap<CreatedNames> };

const caches = new WeakMap<Store, Caches>();

/** The store's caches (made at first use, gone with the store). */
export function cachesOf(store: Store): Caches {
  let found = caches.get(store);
  if (found === undefined) {
    found = { places: boundedMap(CACHE_MAX), names: boundedMap(CACHE_MAX) };
    caches.set(store, found);
  }
  return found;
}
