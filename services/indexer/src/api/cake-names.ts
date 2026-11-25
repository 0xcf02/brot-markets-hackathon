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
 *            - `/api/v1/openings` items (openings.ts; not public), from which the read API copies `cake` onto each
 *              live campaign of `/api/v1/campaigns` and `/api/v1/campaigns/:address` (services/api/src/dto.ts).
 *          Read only from the stored events and `cake_contents`: no RPC, and nothing at all for a row of another kind.
 * Version: 0.1.0
 * Sprint:  49 (lane qs: kind 19's names on list items)
 */
import { getAddressDecoder, type ReadonlyUint8Array } from "@solana/kit";
import { Format, ReaderKind, SubjectSource } from "@brot/sdk/read";

import { contentOf, storedCakeCreate, type CakeContentFacts } from "../cake-content";
import { isHouseDemo } from "../cake-events";
import { cakeAt, openedPlace, type CakeGeneration } from "../cakes";
import type { Store } from "../db/store";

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

/** The verified content of a generation's Cake (its kept `cake_create`, checked against the event's hash), or null. */
export function factsOf(store: Store, generation: CakeGeneration): CakeContentFacts | null {
  const { key, data } = generation.created;
  const kept = storedCakeCreate(store.db, key.signature, Number(key.ixIndex));
  return kept === null ? null : contentOf(data, kept);
}

/** A generation's names: the event's own format, deadline and subjects, and the verified content's parts. */
export function namesOf(store: Store, generation: CakeGeneration): CakeNames {
  const c = generation.created.data;
  const facts = factsOf(store, generation);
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

/**
 * A list item's `house_demo` and `cake` for the stored opening `(address, opening)` of `kind` reading `metric`: `false`
 * and `null` on any kind but 19, with no read; on kind 19 its Cake's flag and names, both `null` when the opening's
 * `CakeCreated` is not found.
 */
export function cakeItemFields(
  store: Store,
  row: { kind: string; metric_account: string; address: string; opening: number },
): CakeItemFields {
  if (row.kind !== ReaderKind[ReaderKind.CakeAnswer]) return OTHER_KIND;
  const place = openedPlace(store, row.address, row.opening);
  const generation = place === null ? null : cakeAt(store, row.metric_account, place, row.address);
  if (generation === null) return { house_demo: null, cake: null };
  return { house_demo: isHouseDemo(generation.created.data.flags), cake: namesOf(store, generation) };
}
