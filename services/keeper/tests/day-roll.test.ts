/**
 * Purpose: when the keeper's day turns over, pure (Sprint 54, lane qs, the day's stage 1; design v2 R7, the second red team's N9). A step back of the
 *          machine's clock at 00:00:01 keeps the count; a roll with neither witness is refused and says `noRoll`; the chain within 600 s of the machine
 *          is one witness; a skew steady over an hour is the other, but only within 1,800 s of the skew stored at the LAST roll, so a machine clock that
 *          stepped a DAY ahead and stayed there (a steady skew of -86,400 s) does not roll (N9), however long it stays.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { DAY_MS, DAY_PROPS as P } from "../src/day-props";
import { dayOf, newRoll, observeHead } from "../src/day-roll";

const D = 20_000; // a UTC day number
const at = (day: number, secs: number) => day * DAY_MS + secs * 1_000;
const SLACK = P.DAY_CLOCK_SLACK_SECS * 1_000;
const HOUR = P.SKEW_SPAN_SECS * 1_000;

describe("the day never goes back", () => {
  test("a machine clock stepped back at 00:00:01 keeps the day and the count's place", () => {
    const s = newRoll(D + 1);
    const step = observeHead(s, at(D, 86_399), at(D + 1, 1));
    expect([step.rolled, step.next.day, step.next.noRoll]).toEqual([false, D + 1, false]);
  });
  test("the same day is no roll, and the first sane skew becomes the anchor", () => {
    const step = observeHead(newRoll(D), at(D, 100), at(D, 103));
    expect([step.rolled, step.next.skewAtRollMs]).toEqual([false, 3_000]);
    expect(observeHead(newRoll(D), at(D, 100), at(D, 100) + 9 * SLACK).next.skewAtRollMs).toBeNull(); // a wild skew is no anchor
  });
});

describe("the first witness: the chain's Clock within 600 s of the machine's", () => {
  test("a head batch at the chain's own midnight rolls", () => {
    const step = observeHead(newRoll(D, 0), at(D + 1, 5), at(D + 1, 2));
    expect([step.rolled, step.next.day, step.next.noRoll, step.next.skewAtRollMs]).toEqual([true, D + 1, false, -3_000]);
  });
  test("a chain 601 s away is no witness: no roll, and it says so", () => {
    const step = observeHead(newRoll(D, 0), at(D + 1, 5), at(D + 1, 5) - SLACK - 1_000);
    expect([step.rolled, step.next.day, step.next.noRoll]).toEqual([false, D, true]);
  });
  test("a chain exactly 600 s away rolls", () => {
    expect(observeHead(newRoll(D, 0), at(D + 1, 5), at(D + 1, 5) - SLACK).rolled).toBe(true);
  });
});

describe("the second witness: a skew steady over an hour, anchored to the last roll", () => {
  const lag = -700_000; // a chain 700 s behind: no first witness
  test("a lagging chain whose skew holds for an hour rolls", () => {
    let s = newRoll(D, lag + 40_000); // the last roll saw a skew of about the same
    let step = observeHead(s, at(D + 1, 100), at(D + 1, 100) + lag);
    expect([step.rolled, step.next.noRoll]).toEqual([false, true]);
    s = step.next;
    step = observeHead(s, at(D + 1, 100) + HOUR, at(D + 1, 100) + HOUR + lag + 20_000); // 20 s drift in an hour: under 60 s
    expect([step.rolled, step.next.day]).toEqual([true, D + 1]);
  });
  test("a skew that moves 60 s or more in the hour is not steady: the sample starts again", () => {
    let step = observeHead(newRoll(D, lag), at(D + 1, 100), at(D + 1, 100) + lag);
    step = observeHead(step.next, at(D + 1, 100) + HOUR, at(D + 1, 100) + HOUR + lag + 61_000);
    expect([step.rolled, step.next.noRoll, step.next.sample?.atMs]).toEqual([false, true, at(D + 1, 100) + HOUR]);
  });
  test("two head batches under an hour apart are no second witness", () => {
    let step = observeHead(newRoll(D, lag), at(D + 1, 100), at(D + 1, 100) + lag);
    step = observeHead(step.next, at(D + 1, 100) + HOUR - 1_000, at(D + 1, 100) + HOUR - 1_000 + lag);
    expect(step.rolled).toBe(false);
  });
  test("N9: a machine clock that stepped a day ahead and stayed there never rolls, however many hours it stays", () => {
    // The chain is right; the machine jumped to the next day at 10:00 and kept going: a steady skew of -86,400 s.
    const jump = DAY_MS;
    let s = newRoll(D, 2_000); // the last roll saw the chain 2 s ahead of the machine
    let rolled = 0;
    for (let hour = 0; hour < 30; hour++) {
      const machine = at(D, 36_000) + jump + hour * HOUR;
      const step = observeHead(s, machine, machine - jump + 2_000);
      s = step.next;
      rolled += step.rolled ? 1 : 0;
    }
    expect([rolled, s.day, s.noRoll]).toEqual([0, D, true]);
    // Without the anchor the same run WOULD have rolled (the red team's finding): the skew is steady for 29 hours.
    expect(dayOf(at(D, 36_000) + jump)).toBe(D + 1);
  });
  test("N9: a steady skew with no anchor at all (no roll and no sane first skew) is refused too", () => {
    let step = observeHead(newRoll(D, null), at(D + 1, 100), at(D + 1, 100) + lag);
    step = observeHead(step.next, at(D + 1, 100) + HOUR, at(D + 1, 100) + HOUR + lag);
    expect([step.rolled, step.next.noRoll]).toEqual([false, true]);
  });
  test("the stepped clock that steps BACK to the true time is a plain same-day observation and clears the word", () => {
    const stuck = observeHead(newRoll(D, 2_000), at(D, 36_000) + DAY_MS, at(D, 36_000) + 2_000);
    expect(stuck.next.noRoll).toBe(true);
    const back = observeHead(stuck.next, at(D, 40_000), at(D, 40_000) + 2_000);
    expect([back.rolled, back.next.noRoll, back.next.day]).toEqual([false, false, D]);
  });
});
