/**
 * Purpose: a race's Cake as the keeper reads it (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 7.8; Sprint 51, lane qs),
 *          pure, held line by line to the program's `cake_record` of a touch (`what` 3; lane qp's interface `aa93f908`,
 *          section 4): each subject's target (an absolute price, or a percent in bps that the subject's baseline turns into a
 *          price), whether a price is "at or past" it in the subject's direction, the touch the Cake holds for a subject
 *          (its record's measure bit: `event_at` the minute, `measure` the price), the book (`book_closes_at`, `info_at`),
 *          and the span of minutes the keeper still has to scan: from the opening to the earliest of the first recorded touch
 *          (a proof of a later minute is `TouchNotEarlier`, so the keeper never sends one), the last settled minute and the
 *          deadline. A subject that already holds a touch at a minute at or before M is not looked at for M (a later minute
 *          never replaces an earlier one). Nothing here reads a clock or the network.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the race)
 *
 * Held to lane qp's `record_touch.rs` and `book.rs` at `bfd1f538`: a percent target compared by cross-multiplication, a
 * touch at or before the book's earliest minute for another subject (a tie) and strictly before a subject's own.
 */
import { CakeState, Direction, Format, type Cake } from "@brot/sdk/read";

import { bit, isPriceSource, MEASURE, BASELINE } from "./cake-rules";

export const MINUTE = 60n;
/** A touch's proof is the first update at or after its minute and published within this many seconds of it (`TouchProofStale`). */
export const TOUCH_FRESH_SECS = 60n;
/** The whole minute at or before `t`. */
export const minuteOf = (t: bigint): bigint => t - (((t % MINUTE) + MINUTE) % MINUTE);

export const isRace = (cake: Pick<Cake, "format">): boolean => cake.format === Format.Race;
const has = (mask: number, b: number) => Math.floor(mask / b) % 2 === 1;

/** The subject's target is a percent in bps (`field` 1) rather than a price (`field` 0). */
export const isPercent = (cake: Cake, i: number): boolean => cake.subjects[i]?.field === 1;

/**
 * The target as a price, to show and to know it is a price: the stored price, or a percent of the baseline once it is
 * recorded (null before), the floor of `baseline * (10000 +- bps) / 10000`. The comparison is NOT made against this number:
 * see `reached`.
 */
export function targetPrice(cake: Cake, i: number): bigint | null {
  const stored = cake.content.targets[i];
  if (stored === undefined) return null;
  if (!isPercent(cake, i)) return stored;
  if (!has(cake.recorded, bit(i, BASELINE))) return null;
  const baseline = cake.records[i]!.baseline;
  const up = cake.subjects[i]!.direction === Direction.Above;
  return (baseline * (up ? 10_000n + stored : 10_000n - stored)) / 10_000n;
}

/**
 * Whether `price` is at or past the subject's target in its direction, as the program compares it (`record_touch.rs`'s
 * `reached`, lane qp's `bfd1f538`): an absolute target by value, a percent target by cross-multiplication,
 * `price * 10000` against `baseline * (10000 +- bps)`, so an exact fraction of a unit counts. False while the target is not a
 * price yet (a percent target with no baseline).
 */
export function reached(cake: Cake, i: number, price: bigint): boolean {
  const stored = cake.content.targets[i];
  if (stored === undefined) return false;
  const above = cake.subjects[i]!.direction === Direction.Above;
  if (!isPercent(cake, i)) return above ? price >= stored : price <= stored;
  if (!has(cake.recorded, bit(i, BASELINE))) return false;
  if (cake.records[i]!.baseline <= 0n) return false; // a baseline at or below zero voids the race (lane qp's fix round): no touch
  const line = cake.records[i]!.baseline * (above ? 10_000n + stored : 10_000n - stored);
  return above ? price * 10_000n >= line : price * 10_000n <= line;
}

export type Touch = { minute: bigint; price: bigint; exponent: number; slot: bigint };

/** The touch the Cake holds for subject `i` (its measure record), or null. */
export function touchOf(cake: Cake, i: number): Touch | null {
  if (!has(cake.recorded, bit(i, MEASURE))) return null;
  const r = cake.records[i]!;
  return { minute: r.eventAt, price: r.measure, exponent: r.exponent, slot: r.measureSlot };
}

/** The subjects the keeper scans prices for: a race's price subjects (a curve's stamp is its own duty). */
export const priceSubjects = (cake: Cake): number[] =>
  Array.from({ length: Math.min(cake.subjectCount, cake.subjects.length) }, (_, i) => i).filter((i) =>
    isPriceSource(cake.subjects[i]!.source),
  );

/** Every percent subject's baseline is recorded: until then its target is no price and the scan has nothing to compare. */
export const targetsKnown = (cake: Cake): boolean => priceSubjects(cake).every((i) => targetPrice(cake, i) !== null);

/** The book is still taking touches at `now` (`RecordOutOfWindow` after `book_closes_at`). */
export const bookOpen = (cake: Pick<Cake, "state" | "bookClosesAt">, now: bigint): boolean =>
  cake.state === CakeState.Open && now < cake.bookClosesAt;

/** The latest minute a touch may still be recorded for: the first recorded touch's, else the deadline. */
export const decisiveMinute = (cake: Pick<Cake, "infoAt" | "content">): bigint =>
  cake.infoAt > 0n ? cake.infoAt : cake.content.deadlineAt;

/**
 * The first minute a touch may be proved for (lane qp's interface, `record_touch::first_minute`): the first whole minute at or
 * after the Cake's creation, never before the opening's minute (`opens_at` is the creation floored to its minute, so a pot
 * created mid-minute starts one minute later).
 */
export function firstMinute(cake: Pick<Cake, "content" | "createdAt">): bigint {
  const created = cake.createdAt;
  const up = created === undefined ? 0n : created + ((MINUTE - (created % MINUTE)) % MINUTE);
  const opened = minuteOf(cake.content.opensAt);
  return up > opened ? up : opened;
}

/**
 * The minutes to scan, `from` to `to` inclusive, on the whole-minute grid: from the opening, to the earlier of the decisive
 * minute and the last minute whose proof can exist (`settle` seconds past it); null when the book is closed, the targets are
 * not all prices yet, or nothing is left. `done` is the last minute already scanned (the keeper's own frontier).
 */
export function scanSpan(
  cake: Cake,
  now: bigint,
  settle: bigint,
  done: bigint | null,
): { from: bigint; to: bigint } | null {
  // A race on curves (question 87) has no minute to scan: its subjects are stamped, not priced (cake-stamp-duty.ts).
  if (!isRace(cake) || priceSubjects(cake).length === 0 || !bookOpen(cake, now) || !targetsKnown(cake)) return null;
  const first = done === null ? firstMinute(cake) : done + MINUTE;
  const settled = minuteOf(now - settle);
  const to = [settled, minuteOf(decisiveMinute(cake)), minuteOf(cake.content.deadlineAt)].reduce((a, b) =>
    a < b ? a : b,
  );
  return first <= to ? { from: first, to } : null;
}

/** Whether subject `i` is still worth a look at minute `m`: no touch of its own at or before `m` (a later one is refused). */
export function wantsMinute(cake: Cake, i: number, m: bigint): boolean {
  const own = touchOf(cake, i);
  return own === null || m < own.minute;
}

/** How many whole minutes are left to scan from `done`, to the minute the book can still take (for the alerts). */
export function minutesBehind(cake: Cake, now: bigint, settle: bigint, done: bigint | null): number {
  const span = scanSpan(cake, now, settle, done);
  return span === null ? 0 : Number((span.to - span.from) / MINUTE) + 1;
}
