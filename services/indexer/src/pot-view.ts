/**
 * Purpose: what a pot's route adds for a race, a period, a count and a ranking (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and
 *          6.8 to 6.11; Sprint 51, lane qs; the shape is api/pot-shapes-formats.ts's `PotFormatView`), pure, from the folded
 *          opening (pot-fold.ts) and the verified ask (pot-content.ts): a race's targets, each subject's earliest touch with
 *          the touches it replaced (a race on curves: the stamps) and the book's close; a period's boundaries and the recorded
 *          crossing interval (a slot's narrow and widened lower bounds and the read's time; an epoch's exact start; a curve's
 *          stamp); a count's subjects with the change each made and whether it counted, and the count once the Cake is
 *          resolved; a ranking's subjects with their changes and its six orders. The verdict (`result.winners`) stays the
 *          Cake's alone: nothing here decides, and every change, `met` and count is `null` before a `CakeResolved`. Read from
 *          the events alone (`CakeRecorded`: `what` 0 baseline, 1 measure, 2 a stamp, 3 a touch, 4 a Clock crossing).
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 *
 * [PROP] A slot crossing's widened lower bound is `read time - 2 x (read slot - N)`, floored at the opening: the program floors it
 * at the Cake's creation time (`record_clock.rs`), which the events do not carry, so a crossing within a minute of the
 * opening may show a bound a few seconds early.
 */
import { CakeState, Direction, Format, SubjectSource, VoidReason, type PotAsk } from "@brot/sdk/read";

import type {
  PotChangeView,
  PotCountView,
  PotFormatView,
  PotRaceView,
  PotRankView,
  PotWhenView,
  RaceSubjectView,
  RaceTouch,
} from "./api/pot-shapes-formats";
import type { Facts } from "./pot-fold";
import { ORDERS } from "./pot-names-formats";

/** A race's book closes an hour after the deadline until a touch lowers it (section 6.8). */
const BOOK_AFTER_DEADLINE = 3_600n;
const text = (n: bigint) => n.toString();
const has = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

type Rec = {
  what: number;
  mask: number;
  d: Facts["recorded"][number];
  slot: bigint;
};
const recordsOf = (f: Facts): Rec[] =>
  f.recorded.map((d, k) => ({ what: d.what, mask: d.subjects, d, slot: f.recordedSlots[k] ?? 0n }));

/** The compact values, eight of them, zero where the opening names none. */
const valuesOf = (ask: PotAsk) => Array.from({ length: 8 }, (_, i) => ask.values?.[i] ?? 0n);

/** The newest record of `what` that names subject `i` (an earlier touch replaces a later one: the last is the earliest). */
const lastOf = (recs: Rec[], whats: number[], i: number) =>
  recs.filter((r) => whats.includes(r.what) && has(r.mask, i)).at(-1) ?? null;

const touchOf = (r: Rec, i: number): RaceTouch => ({
  minute: text(r.d.times[i] ?? 0n),
  price: r.what === 3 ? text(r.d.values[i] ?? 0n) : null,
  exponent: r.what === 3 ? (r.d.exponents[i] ?? 0) : null,
  slot: text(r.d.slots[i] ?? 0n),
  recorded_slot: text(r.slot),
});

function race(f: Facts, ask: PotAsk): PotRaceView {
  const [v, recs] = [valuesOf(ask), recordsOf(f)];
  const subjects = Array.from({ length: f.opened.subjectCount }, (_, i): RaceSubjectView => {
    const s = ask.subjects[i];
    const price = s?.source === SubjectSource.PythPrice;
    const up = s?.direction !== Direction.Below;
    const base = lastOf(recs, [0], i)?.d.values[i] ?? null;
    const percent = price && s?.field === 1;
    const target = !price
      ? null
      : {
          kind: percent ? ("percent" as const) : ("price" as const),
          value: text(v[i]!),
          price: !percent
            ? text(v[i]!)
            : base === null
              ? null
              : text((base * (up ? 10_000n + v[i]! : 10_000n - v[i]!)) / 10_000n),
        };
    const touches = recs.filter((r) => (r.what === 3 || r.what === 2) && has(r.mask, i)).map((r) => touchOf(r, i));
    return {
      subject: i,
      direction: up ? "up" : "down",
      target,
      touch: touches.at(-1) ?? null,
      replaced: touches.slice(0, -1),
    };
  });
  const last = recs.at(-1);
  return {
    kind: "race",
    hold_secs: f.opened.reviewWindowSecs,
    book_closes_at: text(last?.d.bookClosesAt ?? f.opened.deadlineAt + BOOK_AFTER_DEADLINE),
    first_touch_minute: last && (last.d.infoAt ?? 0n) > 0n ? text(last.d.infoAt) : null,
    subjects,
  };
}

function when(f: Facts, ask: PotAsk): PotWhenView {
  const [v, recs] = [valuesOf(ask), recordsOf(f)];
  const subject = ask.subjects[0];
  const stamp = subject?.source === SubjectSource.DbcGraduation;
  const epoch = !stamp && subject?.field === 1;
  const rec = lastOf(recs, stamp ? [2] : [4], 0);
  const target = stamp
    ? { kind: "stamp" as const, value: null }
    : epoch
      ? { kind: "epoch" as const, value: text(ask.epochStart ?? 0n) }
      : { kind: "slot" as const, value: text(v[7]!) };
  let crossing: PotWhenView["crossing"] = null;
  if (rec) {
    const [lower, read, slot] = [rec.d.times[0] ?? 0n, rec.d.values[0] ?? 0n, rec.d.slots[0] ?? 0n];
    if (stamp || epoch)
      crossing = {
        lower: text(lower),
        lower_widened: text(lower),
        upper: text(lower),
        slot: stamp ? null : text(slot),
        exact: true,
      };
    else {
      const wide = read - 2n * (slot - v[7]!);
      const opens = f.opened.opensAt;
      crossing = {
        lower: text(lower),
        lower_widened: text(wide > opens ? wide : opens),
        upper: text(read),
        slot: text(slot),
        exact: false,
      };
    }
  }
  return { kind: "when", target, boundaries: v.slice(0, Math.max(0, f.opened.answerCount - 2)).map(text), crossing };
}

/** `(measure - baseline) * 10000 / baseline`, toward zero; null for a baseline at or below zero. */
const changeOf = (b: bigint, m: bigint) => (b > 0n ? ((m - b) * 10_000n) / b : null);

/** Each subject's change from its two records, once the Cake is resolved. */
function changes(f: Facts, recs: Rec[]): PotChangeView[] {
  const final = f.resolved !== null;
  return Array.from({ length: f.opened.subjectCount }, (_, i) => {
    const b = lastOf(recs, [0], i)?.d.values[i];
    const m = lastOf(recs, [1], i)?.d.values[i];
    const change = final && b !== undefined && m !== undefined ? changeOf(b, m) : null;
    return {
      ...{ subject: i, baseline: b === undefined ? null : text(b), measure: m === undefined ? null : text(m) },
      change_bps: change === null ? null : text(change),
    };
  });
}

function count(f: Facts, ask: PotAsk): PotCountView {
  const [v, recs] = [valuesOf(ask), recordsOf(f)];
  const [lower, m] = [ask.orderDesc === true, v[7]!];
  const final = f.resolved !== null;
  const stamps = ask.subjects[0]?.source === SubjectSource.DbcGraduation;
  const subjects = changes(f, recs).map((c, i) => {
    let met: boolean | null = null;
    if (stamps) met = lastOf(recs, [2], i) !== null ? true : final ? false : null;
    else if (final && c.baseline !== null && c.measure !== null && BigInt(c.baseline) > 0n) {
      const [b, now] = [BigInt(c.baseline), BigInt(c.measure) * 10_000n];
      met = lower ? now < b * (10_000n - m) : now > b * (10_000n + m);
    }
    return {
      ...c,
      ...(stamps ? { measure: lastOf(recs, [2], i) ? text(lastOf(recs, [2], i)!.d.times[i] ?? 0n) : null } : {}),
      met,
    };
  });
  const decided = final && f.voided === VoidReason.None && f.resolved!.data.state === CakeState.Resolved;
  return {
    kind: "count",
    direction: lower ? "lower" : "higher",
    threshold_bps: Number(m),
    range_edges: v.slice(0, Math.max(0, f.opened.answerCount - 1)).map(text),
    subjects,
    count: decided && subjects.every((s) => s.met !== null) ? subjects.filter((s) => s.met).length : null,
  };
}

function rank(f: Facts, ask: PotAsk): PotRankView {
  return {
    kind: "rank",
    order: ask.orderDesc === true ? "lowest_first" : "highest_first",
    subjects: changes(f, recordsOf(f)),
    orders: ORDERS.map((o) => [...o]),
  };
}

/** The view of an opening whose format is one of the four, or `null` (any other format, or an opening not verified). */
export function formatView(f: Facts, ask: PotAsk | null): PotFormatView | null {
  if (ask === null) return null;
  switch (f.opened.format) {
    case Format.Race:
      return race(f, ask);
    case Format.When:
      return when(f, ask);
    case Format.HowMany:
      return count(f, ask);
    case Format.Ranking:
      return rank(f, ask);
    default:
      return null;
  }
}
