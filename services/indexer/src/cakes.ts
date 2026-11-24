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
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19, lane qs)
 */
import { ReaderKind } from "@brot/sdk/read";

import { CAKE_EVENTS, isCakeEvent, isHouseDemo, type CakeCreatedEvent, type CakeEvent } from "./cake-events";
import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";
import type { Place } from "./team-at";

/** One generation of a Cake: its `CakeCreated`, then its other events in chain order, each with its place. */
export type CakeGeneration = { created: CakeCreatedEvent; events: { event: CakeEvent; place: Place }[] };

const after = (a: Place, b: Place) => {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
};

const NAMES = CAKE_EVENTS.map((n) => `'${n}'`).join(", ");

/** The generation of `cake` in force at `place` (an opening's `CampaignOpened`); null when no `CakeCreated` is stored. */
export function cakeAt(store: Store, cake: string, place: Place): CakeGeneration | null {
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
  return created?.name === "CakeCreated" ? { created, events: events.slice(1) } : null;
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

/** Whether an opening of `kind` reading `metric` from `place` is a house demonstration (section 7.9). */
export function houseDemoAt(store: Store, kind: string, metric: string, place: Place | null): boolean {
  if (kind !== ReaderKind[ReaderKind.CakeAnswer] || place === null) return false;
  const generation = cakeAt(store, metric, place);
  return generation !== null && isHouseDemo(generation.created.data.flags);
}

/** Whether the stored opening `(address, opening)` is a house demonstration. */
export function isHouseDemoOpening(store: Store, address: string, opening: number): boolean {
  const row = store.db
    .query("SELECT kind, metric_account FROM campaigns WHERE address = ? AND opening = ?")
    .get(address, opening) as { kind: string; metric_account: string } | null;
  return row !== null && houseDemoAt(store, row.kind, row.metric_account, openedPlace(store, address, opening));
}
