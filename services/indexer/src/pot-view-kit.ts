/**
 * Purpose: what the pot views share (pot-view.ts, pot-view-count.ts; Sprint 51, lane qs): a pot's `CakeRecorded` events in
 *          order with the slot each landed at, the opening's eight compact values (zero where it names none) and the newest
 *          record of a kind that names a subject (a touch replaces a later one only with an earlier one: the last is the
 *          earliest). `what` is 0 a baseline, 1 a measure, 2 a curve's stamp, 3 a race's touch, 4 a Clock crossing.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import type { PotAsk } from "@brot/sdk/read";

import type { Facts } from "./pot-fold";

export const text = (n: bigint) => n.toString();
export const has = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

export type Rec = { what: number; mask: number; d: Facts["recorded"][number]; slot: bigint };

export const recordsOf = (f: Facts): Rec[] =>
  f.recorded.map((d, k) => ({ what: d.what, mask: d.subjects, d, slot: f.recordedSlots[k] ?? 0n }));

/** The compact values, eight of them, zero where the opening names none. */
export const valuesOf = (ask: PotAsk) => Array.from({ length: 8 }, (_, i) => ask.values?.[i] ?? 0n);

/** The newest record of one of `whats` that names subject `i`. */
export const lastOf = (recs: Rec[], whats: number[], i: number) =>
  recs.filter((r) => whats.includes(r.what) && has(r.mask, i)).at(-1) ?? null;
