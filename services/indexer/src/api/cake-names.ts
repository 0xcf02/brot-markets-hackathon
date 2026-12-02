/**
 * Purpose: what a list item needs to name a kind 19 campaign without a second request (QUESTION-FORMATS-SPEC 1.0.5
 *          sections 4.1 and 9; Sprint 49, lane qs; a precondition of bit 19 [PROP: the field's name and shape]): the
 *          item's `cake`, the naming part of the Cake route (cake.ts) under the same names and with the same meaning,
 *          so the site names a card or a row with the functions it already has for that route. `cake` is:
 *            - `format`: the Cake's format by name, "OverUnder" (F2) or "Duel" (F3); "unknown" for any other value;
 *            - `deadline_at`: the Cake's deadline, Unix seconds as a decimal string (a price duel's sentence names it);
 *            - `subjects`: in the Cake's order, each `{ source, field, key, group }`: the source by name ("PythPrice",
 *              "StakePoolYield", "StakePoolSize"), the field, the key (a price's feed id in hex, any other source's
 *              account in base58) and the duel group (0 for A, 1 for B; 0 on F2);
 *            - `order_desc`: F3, group 0's change must be the lower one (YES then backs group 1);
 *            - `line`: F2's line as `{ value, unit }`, `value` a signed decimal string, `unit` "bps" (a rate's change)
 *              or "lamports" (pool sizes' summed growth); `null` on a duel;
 *            - `epochs`: a pool question's `{ start, end }` (E0, E1) as decimal strings; `null` on prices.
 *          The format, the deadline and each subject's source, field and key are the stored `CakeCreated`'s own. Each
 *          `group`, `order_desc`, `line` and `epochs` come from the creating `cake_create` kept in `cake_contents`
 *          (../cake-content.ts) and are served only when those bytes rebuild the event's content hash; `null` otherwise
 *          (a file without the table, a Cake created another way), never a guess. The whole `cake` is `null` on every
 *          other kind and when the opening's `CakeCreated` is not found (the indexer cannot tell).
 *          The items that carry it, each additive (no other field changes, an older reader ignores it):
 *            - `/api/v1/closed-campaigns` items (closed.ts), and so `/api/v1/wins/:key`'s `campaign` (shared-win.ts);
 *            - `/api/v1/wallets/:address/entries` items (wallet-pages.ts), with `house_demo` (`true`, `false`, or
 *              `null` when the indexer cannot tell) so a wallet's wins leave a demonstration out without a second read;
 *            - `/api/v1/openings` items (openings.ts; not public), with `house_demo` too, from which the read API copies
 *              `cake` and `house_demo` onto each live campaign of `/api/v1/campaigns` and `/api/v1/campaigns/:address`
 *              (services/api/src/dto.ts).
 *          Read only from the stored events and `cake_contents`: no RPC, and nothing at all for a row of another kind.
 *          Since the fix round (red team M1 and M2): a stored `CakeCreated` that does not decode gives that item `cake`
 *          and `house_demo` `null` (the indexer cannot tell), never a failed page, and is reported once per opening
 *          (`oncePerOpening`, the `cake_unreadable` alert); a list item decodes only its own `CakeCreated` (cakes.ts's
 *          `createdRowAt`), and the names of a creation event are kept per store (cake-cache.ts), so the hash is not
 *          rebuilt on every list call.
 * Version: 0.3.0 (Sprint 54: `house_demo` of kinds 9 to 18 by origin; 0.2.0, Sprint 49's fix round: the unreadable event, the cache, `house_demo`; 0.1.0)
 * Sprint:  49 (lane qs: kind 19's names on list items); 54
 */
import { getAddressDecoder, type ReadonlyUint8Array } from "@solana/kit";
import { Format, ReaderKind, SubjectSource } from "@brot/sdk/read";

import { demoByOrigin, isDemoKind } from "../demo-kinds";
import { contentOf, storedCakeCreate, type CakeContentFacts } from "../cake-content";
import { isHouseDemo, type CakeCreatedEvent } from "../cake-events";
import { createdRowAt, openedPlace } from "../cakes";
import { revive } from "../codec";
import type { Store } from "../db/store";
import { cachesOf } from "./cake-cache";

/** F2's line in its unit; a signed decimal string. */
export type CakeLine = { value: string; unit: "bps" | "lamports" };
/** A pool question's two epochs, decimal strings. */
export type CakeEpochs = { start: string; end: string };
/** One subject as a name needs it; `group` is null when the content was not rebuilt. */
export type CakeNameSubject = { source: string; field: number; key: string; group: number | null };
/** A list item's `cake`: the naming part of the Cake route, under the route's own names. */
export type CakeNames = {
  format: string;
  deadline_at: string;
  subjects: CakeNameSubject[];
  order_desc: boolean | null;
  line: CakeLine | null;
  epochs: CakeEpochs | null;
};
/** What a list item of any kind carries about its Cake: both `null`-able, `house_demo` false on another kind. */
export type CakeItemFields = { house_demo: boolean | null; cake: CakeNames | null };

const hex = (bytes: ArrayLike<number>) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** The subject's key: a Pyth price's feed id in hex, any other source's account in base58. */
export const keyOf = (source: number, key: ReadonlyUint8Array): string =>
  source === SubjectSource.PythPrice ? hex(key) : getAddressDecoder().decode(key);

const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];

/** `order_desc`, F2's line in its unit and a pool question's epochs, from the verified content; all null without it. */
export function contentFields(facts: CakeContentFacts | null, format: Format, source: SubjectSource | undefined) {
  if (facts === null) return { order_desc: null, line: null, epochs: null };
  const unit = source === SubjectSource.StakePoolSize ? ("lamports" as const) : ("bps" as const);
  return {
    order_desc: facts.orderDesc,
    line: format === Format.OverUnder ? { value: facts.line.toString(), unit } : null,
    epochs:
      source !== undefined && POOLS.includes(source)
        ? { start: facts.epochStart.toString(), end: facts.epochEnd.toString() }
        : null,
  };
}

/** The verified content of a Cake's creation (its kept `cake_create`, checked against the event's hash), or null. */
export function factsOf(store: Store, created: CakeCreatedEvent): CakeContentFacts | null {
  const { key, data } = created;
  const kept = storedCakeCreate(store.db, key.signature, Number(key.ixIndex));
  return kept === null ? null : contentOf(data, kept);
}

/** A Cake's names: the event's own format, deadline and subjects, and the verified content's parts. */
export function namesOf(store: Store, created: CakeCreatedEvent): CakeNames {
  const c = created.data;
  const facts = factsOf(store, created);
  const count = Math.min(c.subjectCount, c.subjects.length);
  return {
    format: Format[c.format] ?? "unknown",
    deadline_at: c.deadlineAt.toString(),
    subjects: c.subjects.slice(0, count).map((s, i) => ({
      source: SubjectSource[s.source] ?? "unknown",
      field: s.field,
      key: keyOf(s.source, s.key),
      group: facts?.groups[i] ?? null,
    })),
    ...contentFields(facts, c.format, c.subjects[0]?.source),
  };
}

const OTHER_KIND: CakeItemFields = { house_demo: false, cake: null };
const UNKNOWN: CakeItemFields = { house_demo: null, cake: null };

/** What an unreadable opening reports: where it is and the error's name, never its message or its bytes. */
export type Unreadable = { campaign: string; opening: number; cake: string; error: string };
/** `origin` is read by the lists that hold it (closed, openings, a wallet's): kinds 9 to 18 are a demonstration when the house opened them. */
type ItemRow = { kind: string; metric_account: string; address: string; opening: number; origin?: string };

/** `report`, once for each opening (a bounded set of the ones already told): the alert is not repeated per request. */
export function oncePerOpening(report: (u: Unreadable) => void, max = 10_000): (u: Unreadable) => void {
  const told = new Set<string>();
  return (u) => {
    const key = `${u.campaign}:${u.opening}`;
    if (told.has(key)) return;
    if (told.size >= max) told.clear();
    told.add(key);
    report(u);
  };
}

/** The item's fields from the stored events: the opening's place, the `CakeCreated` in its slot, its names. */
function fieldsOf(store: Store, row: ItemRow): CakeItemFields {
  const cache = cachesOf(store);
  const placeKey = `${row.address}:${row.opening}`;
  const place = cache.places.get(placeKey) ?? openedPlace(store, row.address, row.opening);
  if (place === null) return UNKNOWN;
  cache.places.set(placeKey, place);
  // The program's fresh-Cake rule: created and attached in the opening's slot, and naming this campaign.
  const stored = createdRowAt(store, row.metric_account, place);
  if (stored === null || stored.slot !== place[0]) return UNKNOWN;
  const key = `${stored.signature}:${stored.ix_index}:${stored.inner_index}`;
  let kept = cache.names.get(key);
  if (kept === undefined) {
    const created = revive(stored);
    if (created.name !== "CakeCreated") return UNKNOWN;
    const fields = { house_demo: isHouseDemo(created.data.flags), cake: namesOf(store, created) };
    kept = { owner: created.data.owner, fields };
    cache.names.set(key, kept);
  }
  return kept.owner === row.address ? kept.fields : UNKNOWN;
}

/**
 * A list item's `house_demo` and `cake` for the stored opening `(address, opening)` of `kind` reading `metric`: `false`
 * and `null` on any kind but 19, with no read; on kind 19 its Cake's flag and names, both `null` when the opening's
 * `CakeCreated` is not found or does not decode (then `onUnreadable` hears of it, and the page still answers).
 */
export function cakeItemFields(store: Store, row: ItemRow, onUnreadable?: (u: Unreadable) => void): CakeItemFields {
  if (isDemoKind(row.kind)) return { house_demo: demoByOrigin(row.origin), cake: null }; // Sprint 54: kinds 9 to 18, by origin
  if (row.kind !== ReaderKind[ReaderKind.CakeAnswer]) return OTHER_KIND;
  try {
    return fieldsOf(store, row);
  } catch (caught) {
    const error = caught instanceof Error ? caught.name : "Error";
    onUnreadable?.({ campaign: row.address, opening: row.opening, cake: row.metric_account, error });
    return UNKNOWN;
  }
}
