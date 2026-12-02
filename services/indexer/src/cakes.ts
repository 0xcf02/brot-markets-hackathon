/**
 * Purpose: a kind 19 opening's Cake from the indexer's stored events (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 7.9
 *          and 9; Sprint 47, lane qs). The Cake's events are stored with no campaign (`events.campaign` null, so they
 *          never enter a campaign's `seq` continuity, its pages or its projections, gaps.ts and project.ts) and under
 *          the Cake's address (`events.subject`, project-records.ts), so `CakeReleased`, which names no owner, sits with
 *          its `CakeCreated`; their campaign is the `owner` they carry, and the opening's metric account. A Cake's
 *          address is `["cake", campaign]`: once released it can be created again for a later opening of a reused
 *          campaign address, so an opening's Cake is the generation in force at its `CampaignOpened`, from the last
 *          `CakeCreated` at or before it up to the next one. A house demonstration (section 7.9) is read from that
 *          `CakeCreated`'s flags, for the Crumbs (project.ts) and a shared win (api/shared-win.ts).
 *          Sprint 54: a house campaign of kind 9 to 18 is a demonstration too, by its origin alone (demo-kinds.ts).
 * Version: 0.5.0 (Sprint 54: kinds 9 to 18 by origin; 0.4.0, Sprint 49's fix round: `createdRowAt`, one event for a list item; 0.3.0, Sprint 48's fix round:
 *          `houseDemoOf`, `null` when the file cannot tell; 0.2.0, the fix round: a generation only in its opening's
 *          slot and for its owner, red team L4; 0.1.0)
 * Sprint:  47 (the Cake and kind 19, lane qs); 48; 49; 54
 */
import { ReaderKind } from "@brot/sdk/read";

import { CAKE_EVENTS, isCakeEvent, isHouseDemo, type CakeCreatedEvent, type CakeEvent } from "./cake-events";
import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";
import { demoByOrigin, isDemoKind } from "./demo-kinds";
import type { Place } from "./team-at";

/** One generation of a Cake: its `CakeCreated`, then its other events in chain order, each with its place. */
export type CakeGeneration = { created: CakeCreatedEvent; events: { event: CakeEvent; place: Place }[] };

const after = (a: Place, b: Place) => {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
};

const NAMES = CAKE_EVENTS.map((n) => `'${n}'`).join(", ");

/**
 * The generation of `cake` attached by the opening at `place` (its `CampaignOpened`) of `owner`: its `CakeCreated` must
 * be in that opening's slot (the program's fresh-Cake rule: created and attached in one slot) and name `owner`, so a
 * reused address never mixes two generations (Sprint 47's fix round, red team L4); null otherwise.
 */
export function cakeAt(store: Store, cake: string, place: Place, owner: string): CakeGeneration | null {
  const rows = store.db
    .query(
      `SELECT ${STORED_EVENT}, ord, name FROM events WHERE subject = ? AND name IN (${NAMES})
       ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all(cake) as (StoredEvent & { ord: number; name: string })[];
  const placed = rows.map((r) => ({ row: r, place: [r.slot, r.ord, r.ix_index, r.inner_index] as Place }));
  const starts = placed.flatMap((p, i) => (p.row.name === "CakeCreated" && !after(p.place, place) ? [i] : []));
  const start = starts[starts.length - 1];
  if (start === undefined) return null;
  const next = placed.findIndex((p, i) => i > start && p.row.name === "CakeCreated");
  const events = placed.slice(start, next === -1 ? undefined : next).flatMap(({ row, place: at }) => {
    const event = revive(row);
    return isCakeEvent(event) ? [{ event, place: at }] : [];
  });
  const created = events[0]?.event;
  if (created?.name !== "CakeCreated" || created.data.owner !== owner || events[0]!.place[0] !== place[0]) return null;
  return { created, events: events.slice(1) };
}

/**
 * The stored `CakeCreated` of `cake` in force at `place` (the last one at or before it), not yet decoded, so a list
 * item decodes that one event and not the whole generation (Sprint 49's fix round, red team M2); null when none.
 */
export function createdRowAt(store: Store, cake: string, place: Place): StoredEvent | null {
  const rows = store.db
    .query(
      `SELECT ${STORED_EVENT}, ord FROM events WHERE subject = ? AND name = 'CakeCreated'
       ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all(cake) as (StoredEvent & { ord: number })[];
  const before = rows.filter((r) => !after([r.slot, r.ord, r.ix_index, r.inner_index], place));
  return before[before.length - 1] ?? null;
}

/** The place of an opening's `CampaignOpened`; null when it is not stored. */
export function openedPlace(store: Store, address: string, opening: number): Place | null {
  const row = store.db
    .query(
      `SELECT slot, ord, ix_index, inner_index FROM events
       WHERE campaign = ? AND opening = ? AND name = 'CampaignOpened'`,
    )
    .get(address, opening) as { slot: number; ord: number; ix_index: number; inner_index: number } | null;
  return row === null ? null : [row.slot, row.ord, row.ix_index, row.inner_index];
}

/**
 * Whether an opening of `kind` reading `metric` from `place` is a house demonstration (section 7.9): on kinds 9 to 18 a house
 * opening is (`origin`; `null` when the caller did not read it), `false` on any kind below 9, and on kind 19 the flag of its
 * Cake's `CakeCreated`, or `null` when the file holds no such generation (Sprint 48's fix round, lane qw's red team M1: the
 * indexer cannot tell, and says so).
 */
export function houseDemoOf(store: Store, kind: string, metric: string, place: Place | null, owner: string, origin?: string | null) {
  if (isDemoKind(kind)) return demoByOrigin(origin);
  if (kind !== ReaderKind[ReaderKind.CakeAnswer]) return false;
  const generation = place === null ? null : cakeAt(store, metric, place, owner);
  return generation === null ? null : isHouseDemo(generation.created.data.flags);
}

/** `houseDemoOf`, an opening the file cannot tell about read as none (the Crumbs, the points, the shared win). */
export const houseDemoAt = (store: Store, kind: string, metric: string, place: Place | null, owner: string, origin?: string | null) =>
  houseDemoOf(store, kind, metric, place, owner, origin) === true;

/** Whether the stored opening `(address, opening)` is a house demonstration. */
export function isHouseDemoOpening(store: Store, address: string, opening: number): boolean {
  const row = store.db
    .query("SELECT kind, metric_account, origin FROM campaigns WHERE address = ? AND opening = ?")
    .get(address, opening) as { kind: string; metric_account: string; origin: string } | null;
  return (
    row !== null &&
    houseDemoAt(store, row.kind, row.metric_account, openedPlace(store, address, opening), address, row.origin)
  );
}
