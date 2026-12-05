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
import { Direction, Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import type { PotRaceView, PotWhenView, RaceSubjectView, RaceTouch, PotFormatView } from "./api/pot-shapes-formats";
import type { Facts } from "./pot-fold";
import { count, rank } from "./pot-view-count";
import { guessView } from "./pot-view-guess";
import { has, lastOf, recordsOf, text, valuesOf, type Rec } from "./pot-view-kit";

/** A race's book closes an hour after the deadline until a touch lowers it (section 6.8). */
const BOOK_AFTER_DEADLINE = 3_600n;

const touchOf = (r: Rec, i: number): RaceTouch => ({
  minute: text(r.d.times[i] ?? 0n),
  price: r.what === 3 ? text(r.d.values[i] ?? 0n) : null,
  exponent: r.what === 3 ? (r.d.exponents[i] ?? 0) : null,
  slot: text(r.d.slots[i] ?? 0n),
  recorded_slot: text(r.slot),
});

/** A race's book close (the pot lists serve it too): the deadline plus an hour until a touch lowers it; null for an older event or no race. */
export function bookClosesOf(f: Facts): string | null {
  if (f.opened.format !== Format.Race) return null;
  const last = recordsOf(f).at(-1);
  if (!last) return text(f.opened.deadlineAt + BOOK_AFTER_DEADLINE);
  return last.d.bookClosesAt != null && last.d.bookClosesAt > 0n ? text(last.d.bookClosesAt) : null;
}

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
          // The feed's own scale, from the last record of the subject (a closed race's targets are scaled per subject); null before.
          exponent: recs.filter((r) => has(r.mask, i)).at(-1)?.d.exponents[i] ?? null,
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
    // An event from before the book (447 bytes, `bookClosesAt` null in the SDK) says none: null, never the deadline's hour.
    book_closes_at: bookClosesOf(f),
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
    case Format.Guess:
      return guessView(f, ask);
    default:
      return null;
  }
}
