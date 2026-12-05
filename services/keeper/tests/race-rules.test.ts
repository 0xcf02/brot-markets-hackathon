/**
 * Purpose: the keeper's reading of a race's Cake, pure (Sprint 51, lane qs; QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8;
 *          lane qp's interface `aa93f908`, section 4): the target of a subject (an absolute price, or a percent of its recorded
 *          baseline, up or down), when a price is at or past it, the touch the Cake holds, the span of minutes still to scan
 *          (never past the first recorded touch, the last settled minute or the deadline; none while the book is closed or a
 *          percent target has no baseline), which subjects a minute is worth a look for, and when the Cake is decidable: a race
 *          waits for its book and then resolves on what was proven, whatever records are missing. A race's records: nothing
 *          for an absolute target, a baseline for a percent one, never a measure. Fails without Sprint 51's rules.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Direction, Format, SubjectSource } from "@brot/sdk/read";

import { bit, cakeDecidable, missingRecords } from "../src/cake-rules";
import {
  bookOpen,
  decisiveMinute,
  minuteOf,
  minutesBehind,
  reached,
  scanSpan,
  targetPrice,
  targetsKnown,
  touchOf,
  wantsMinute,
} from "../src/race-rules";
import { cake } from "./kit/cake-fixture";
import { DEADLINE, OPEN, race } from "./kit/race-fixture";

const SETTLE = 5n;

describe("a race's targets", () => {
  test("an absolute target is its price; a percent target is the baseline moved by its bps, once recorded", () => {
    const up = race({ fields: [0, 1], targets: [8_000n, 1_000n], baselines: [1], baseline: 100_000n });
    expect([targetPrice(up, 0), targetPrice(up, 1)]).toEqual([8_000n, 110_000n]);
    const down = race({
      fields: [1],
      directions: [Direction.Below],
      targets: [1_000n],
      baselines: [0],
      baseline: 100_000n,
    });
    expect(targetPrice(down, 0)).toBe(90_000n);
    // The floor of baseline * (10000 +- bps) / 10000.
    expect(targetPrice(race({ fields: [1], targets: [333n], baselines: [0], baseline: 10n }), 0)).toBe(10n);
    expect(targetPrice(race({ fields: [1], targets: [1_000n] }), 0)).toBeNull(); // no baseline yet
    expect(targetsKnown(race({ fields: [1], targets: [1_000n] }))).toBe(false);
    expect(targetsKnown(race({ fields: [1], targets: [1_000n], baselines: [0] }))).toBe(true);
  });

  test("a price is at or past the target in the subject's direction", () => {
    const c = race({ directions: [Direction.Above, Direction.Below], targets: [8_000n, 70_000n] });
    expect([reached(c, 0, 7_999n), reached(c, 0, 8_000n), reached(c, 0, 9_000n)]).toEqual([false, true, true]);
    expect([reached(c, 1, 70_001n), reached(c, 1, 70_000n), reached(c, 1, 1n)]).toEqual([false, true, true]);
    expect(reached(race({ fields: [1], targets: [100n] }), 0, 10n ** 9n)).toBe(false); // no price target yet
  });

  test("a percent target is compared by cross-multiplication, as the program does (price * 10000 against baseline * factor)", () => {
    // Baseline 10, +3.33%: the line is 10.333: 10 is under it (the floor, 10, would have said "reached"), 11 is past it.
    const up = race({ fields: [1], targets: [333n], baselines: [0], baseline: 10n });
    expect([reached(up, 0, 10n), reached(up, 0, 11n)]).toEqual([false, true]);
    // Down 3.33%: the line is 9.667: 9 is past it, 10 is not.
    const down = race({ fields: [1], directions: [Direction.Below], targets: [333n], baselines: [0], baseline: 10n });
    expect([reached(down, 0, 10n), reached(down, 0, 9n)]).toEqual([false, true]);
    // Exactly on the line counts (at or past): +10% of 100,000 is 110,000.
    const exact = race({ fields: [1], targets: [1_000n], baselines: [0], baseline: 100_000n });
    expect([reached(exact, 0, 109_999n), reached(exact, 0, 110_000n)]).toEqual([false, true]);
  });

  test("the touch the Cake holds is a subject's measure record: its minute, price and slot", () => {
    const c = race({ touches: { 1: OPEN + 600n }, touchPrice: 70_050n });
    expect(touchOf(c, 0)).toBeNull();
    expect(touchOf(c, 1)).toEqual({ minute: OPEN + 600n, price: 70_050n, exponent: -8, slot: 77n });
    expect(decisiveMinute(c)).toBe(OPEN + 600n);
    expect(decisiveMinute(race())).toBe(DEADLINE); // none: the deadline
  });
});

describe("the minutes to scan", () => {
  test("from the opening to the last settled minute, one frontier at a time, never past the deadline", () => {
    const c = race();
    expect(scanSpan(c, OPEN + 130n, SETTLE, null)).toEqual({ from: OPEN, to: OPEN + 120n });
    expect(scanSpan(c, OPEN + 124n, SETTLE, null)).toEqual({ from: OPEN, to: OPEN + 60n }); // minute 120's update is not 5 s old
    expect(scanSpan(c, OPEN + 130n, SETTLE, OPEN + 120n)).toBeNull(); // nothing new
    expect(scanSpan(c, OPEN + 190n, SETTLE, OPEN + 60n)).toEqual({ from: OPEN + 120n, to: OPEN + 180n });
    expect(scanSpan(c, DEADLINE + 1_000n, SETTLE, null)).toEqual({ from: OPEN, to: DEADLINE });
  });

  test("never past the first recorded touch: a proof of a later minute is refused, so it is not even looked for", () => {
    const c = race({ touches: { 0: OPEN + 300n } });
    expect(scanSpan(c, OPEN + 6_000n, SETTLE, null)).toEqual({ from: OPEN, to: OPEN + 300n });
    expect(scanSpan(c, OPEN + 6_000n, SETTLE, OPEN + 300n)).toBeNull();
    expect(minutesBehind(c, OPEN + 6_000n, SETTLE, null)).toBe(6);
    expect(minutesBehind(c, OPEN + 6_000n, SETTLE, OPEN + 300n)).toBe(0);
  });

  test("none on a race of curves: its subjects are stamped, not priced, so no scan is behind", () => {
    const curves = race();
    for (const s of curves.subjects) (s as { source: number }).source = SubjectSource.DbcGraduation;
    expect(scanSpan(curves, OPEN + 600n, SETTLE, null)).toBeNull();
    expect(minutesBehind(curves, OPEN + 600n, SETTLE, null)).toBe(0);
  });

  test("none while the book is closed, a percent baseline is missing, or the Cake is not a race", () => {
    expect(scanSpan(race({ bookClosesAt: OPEN + 500n }), OPEN + 500n, SETTLE, null)).toBeNull();
    expect(bookOpen(race({ bookClosesAt: OPEN + 500n }), OPEN + 499n)).toBe(true);
    expect(
      scanSpan(race({ fields: [1, 1], targets: [100n, 100n], baselines: [0] }), OPEN + 600n, SETTLE, null),
    ).toBeNull();
    expect(
      scanSpan(cake({ sources: [SubjectSource.PythPrice], format: Format.MultipleChoice }), OPEN + 600n, SETTLE, null),
    ).toBeNull();
    expect(minuteOf(OPEN + 59n)).toBe(OPEN);
  });

  test("a subject is looked at for a minute only if it holds no touch at or before it", () => {
    const c = race({ touches: { 0: OPEN + 300n } });
    expect([wantsMinute(c, 0, OPEN + 240n), wantsMinute(c, 0, OPEN + 300n), wantsMinute(c, 0, OPEN + 360n)]).toEqual([
      true,
      false,
      false,
    ]);
    expect(wantsMinute(c, 1, OPEN + 360n)).toBe(true); // another subject: no touch of its own
  });
});

describe("a race in the keeper's records and its resolution", () => {
  test("no record is missing for absolute targets; a percent target's baseline only; never a measure", () => {
    expect(missingRecords(race(), OPEN + 10n, 0n, true)).toEqual([]);
    const percent = race({ fields: [1, 0], targets: [500n, 70_000n] });
    expect(missingRecords(percent, OPEN + 10n, 0n, true).map((m) => [m.subject, m.what, m.window])).toEqual([
      [0, 0, "due"],
    ]);
    expect(missingRecords(race({ fields: [1], targets: [500n], baselines: [0] }), OPEN + 10n, 0n, true)).toEqual([]);
    // Another format's Cake keeps both records, so nothing of Sprint 50 moved.
    expect(missingRecords(cake({ sources: [SubjectSource.PythPrice] }), 0n, 0n, true).map((m) => m.what)).toEqual([
      0, 1,
    ]);
  });

  test("the Cake is decidable at its book's close, not before; a percent race waits for its baselines inside their grace", () => {
    const absolute = race();
    expect(cakeDecidable(absolute, DEADLINE + 3_599n, 0n, true)).toBe(false);
    // Sprint 52 (liveness, race-live.ts): a no-touch race on prices is not decidable at its book's close without every subject's
    // liveness record; with them it is.
    expect(cakeDecidable(absolute, DEADLINE + 3_600n, 0n, true)).toBe(false);
    (absolute.reserved as Uint8Array)[8] = 0b11; // live_made: both subjects
    expect(cakeDecidable(absolute, DEADLINE + 3_600n, 0n, true)).toBe(true);
    // A percent race whose baseline is not recorded waits inside the price grace (the program's `waiting`), then voids.
    const c = race({ fields: [1], targets: [500n] });
    expect(cakeDecidable(c, DEADLINE + 3_600n, 0n, true)).toBe(false);
    expect(cakeDecidable(c, OPEN + 86_400n, 0n, true)).toBe(false);
    expect(cakeDecidable(c, OPEN + 86_401n, 0n, true)).toBe(true); // MissedWindow
    // A baseline recorded stale voids at once (`StaleFeed`), before the book.
    const stale = race({ fields: [1], targets: [500n], baselines: [0], stale: bit(0, 0) });
    expect(cakeDecidable(stale, OPEN + 100n, 0n, true)).toBe(true);
    // Decided early: the first touch lowers the book to its record plus the hold, so it resolves before the deadline.
    const early = race({ touches: { 0: OPEN + 300n }, bookClosesAt: OPEN + 400n });
    expect([cakeDecidable(early, OPEN + 399n, 0n, true), cakeDecidable(early, OPEN + 400n, 0n, true)]).toEqual([
      false,
      true,
    ]);
    expect(bit(0, 1)).toBe(2); // the touch's record bit is the measure's
  });
});
