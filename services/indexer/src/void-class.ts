/**
 * Purpose: the class of a stored void as the indexer reads it (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, "Where the
 *          byte is read"; Sprint 46, lane qs), through the SDK's `campaignVoidClass(campaign, cluster)`, which reads
 *          P-1's byte (the campaign's offset 765): at 1 a Pyth failure on kinds 0 and 8 is a house failure, and
 *          `ExponentChanged` is one at any byte. The indexer keeps no campaign account, so the byte is the one the
 *          opening copied, rebuilt from the events: the formats section's `price_failure_house` in the last
 *          `ConfigChanged` stored before the opening's `CampaignOpened` (chain order), for the kinds that read a Pyth
 *          feed (`price_failure.rs`: `switch_of`, then `copy` for `reads_feed`); 0 with no section, an unset one, or any
 *          other kind. The admin panel's pending fees (admin/pending.ts) and the KPIs (kpis.ts) class voids here.
 *          Since Sprint 47, a kind 19 opening holds 1 whatever the switch (`copy` writes it), so its `StaleFeed` and
 *          `ExponentChanged` are house failures; the team's void refuses a `TeamOutsideCause` over such a void
 *          (`HouseFailureRelabel`, 6377), and any stored reason is classed as `campaign_void_class` classes it.
 * Version: 0.4.0 (Sprint 57, A4: the read mode; 0.3.0, the Sprint 54 train's fix round: the opening's origin, D54-13; 0.2.0, Sprint 47: kind 19 holds 1; 0.1.0, Sprint 46)
 * Sprint:  46 (the question expansion's services, lane qs); 47 (lane qs); 57 (lane qs)
 *
 * The mainnet build's `ConfigChanged` carries no formats section, so its openings rebuild as 0, as that build writes them.
 * Since Sprint 57 (A4) the class reads the byte in the SDK's read mode on every cluster, a mainnet one included, so the day the
 * program grows it is already applied. Today's mainnet answers do not change for two reasons, not one: the byte is rebuilt as 0
 * (no formats section, no switch), AND the rule that needs no byte, a house kind 19's `UnreadableAccount` (D54-13), cannot
 * occur because the mainnet build knows no kind 19 (tests/sdk/clusters-read.test.ts holds both).
 * A stored kind or reason that no variant names is a hard error (`RangeError`), never a guessed class. tests/void-class.test.ts holds the rule to the program's source.
 */
import {
  campaignVoidClass,
  Origin,
  ReaderKind,
  readsFeed,
  VoidReason,
  type Cluster,
  type DecodedEvent,
  type VoidClass,
} from "@brot/sdk/read";

import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";
import type { Place } from "./team-at";

/** The switch each `ConfigChanged` left: set only when the section is set and its byte is 1 (`switch_of`). */
export type SwitchStep = { place: Place; on: boolean };

function switchOf(event: DecodedEvent): boolean {
  if (event.name !== "ConfigChanged") return false;
  const formats = (event.data as { formats?: { sectionSet: boolean; priceFailureHouse: boolean } }).formats;
  return formats !== undefined && formats.sectionSet && formats.priceFailureHouse;
}

/** Every `ConfigChanged`, with P-1's switch it left, in chain order. */
export function switchTimeline(store: Store): SwitchStep[] {
  const rows = store.db
    .query(
      `SELECT ${STORED_EVENT}, ord FROM events WHERE name = 'ConfigChanged' ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all() as (StoredEvent & { ord: number })[];
  return rows.map((row) => ({ place: [row.slot, row.ord, row.ix_index, row.inner_index], on: switchOf(revive(row)) }));
}

const before = (a: Place, b: Place) => {
  for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
};

/** A stored enum name as its number; a name no variant has is a hard error. */
function numberOf<E extends Record<string, string | number>>(names: E, name: string, what: string): number {
  const value = (names as Record<string, string | number>)[name];
  if (typeof value !== "number") throw new RangeError(`no ${what} named "${name}"`);
  return value;
}

/** P-1's byte of `address`'s opening `opening`, as the opening copied it. */
export function priceFailureByte(store: Store, timeline: readonly SwitchStep[], address: string, opening: number) {
  const row = store.db
    .query(
      `SELECT slot, ord, ix_index, inner_index, data FROM events
       WHERE campaign = ? AND opening = ? AND name = 'CampaignOpened'`,
    )
    .get(address, opening) as { slot: number; ord: number; ix_index: number; inner_index: number; data: string } | null;
  if (row === null) return 0;
  const kind = Number((JSON.parse(row.data) as { kind: number }).kind);
  // Sprint 47: every kind 19 opening writes 1, whatever the switch (`copy`, price_failure.rs).
  if (kind === ReaderKind.CakeAnswer) return 1;
  if (!readsFeed(kind as ReaderKind)) return 0;
  const at: Place = [row.slot, row.ord, row.ix_index, row.inner_index];
  let on = false;
  for (const step of timeline) {
    if (!before(step.place, at)) break;
    on = step.on;
  }
  return on ? 1 : 0;
}

/** What the class reads of a stored opening: its address and opening, its kind's and reason's names. */
export type StoredVoid = { address: string; opening: number; kind: string; void_reason: string | null };

/**
 * The class of the opening's stored reason, through the SDK's `campaignVoidClass` with the byte its opening copied;
 * null for `None`, which is not a void. `timeline` is `switchTimeline(store)`, read once per pass.
 */
export function storedVoidClass(
  store: Store,
  timeline: readonly SwitchStep[],
  row: StoredVoid,
  cluster: Cluster = "devnet",
): VoidClass | null {
  const reserved = new Uint8Array(259);
  reserved[0] = priceFailureByte(store, timeline, row.address, row.opening);
  const kind = numberOf(ReaderKind, row.kind, "ReaderKind");
  const voidReason = numberOf(VoidReason, row.void_reason ?? "None", "VoidReason");
  // D54-13: a house kind 19 campaign's `UnreadableAccount` is a house failure, which the class reads from the opening's origin.
  const stored = store.db
    .query("SELECT origin FROM campaigns WHERE address = ? AND opening = ?")
    .get(row.address, row.opening) as { origin: string } | null;
  const origin = stored === null ? Origin.Paid : numberOf(Origin, stored.origin, "Origin");
  // Sprint 57 (A4): the indexer reads P-1's byte on every cluster (the SDK's read list), so a mainnet upgrade finds it reading.
  return campaignVoidClass({ kind, voidReason, reserved, origin }, cluster, "read");
}
