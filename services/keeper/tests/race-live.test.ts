/**
 * Purpose: a race's liveness record at its deadline (src/race-live.ts, src/cake-rules.ts `raceDecidable`, src/cake-duty.ts; Sprint 52's fix
 *          round, decision 10; lane qp's interface PART B), pure: the three masks are read from the Cake's reserve (8, 12, 16); a no-touch race on
 *          Pyth prices lacks one record a price subject, with the window `[deadline, deadline + price_grace]` as the price records have, a percent
 *          subject waiting for its baseline; a race with a touch, a race on curves, a Cake that is not a pot's or not open lacks none; `liveKnown` is
 *          the program's verdict rule (every subject made, a stale or changed-exponent mark, or the grace over); the race is decidable only
 *          once its book closed AND liveness is known; the instruction is `cake_record` what 5, one subject, `at` 0, the proof after the listed
 *          slots. The end to end on LiteSVM is race-live-keeper.test.ts.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { potCakeAddress } from "@brot/sdk/read";

import { getCakeRecordInstructionDataDecoder } from "../../../packages/sdk/src/idl/generated/instructions";
import { raceDecidable } from "../src/cake-rules";
import { cakeLiveIx, liveKnown, liveMarks, liveMissing, LIVE } from "../src/race-live";
import { KEY } from "./kit/accounts";
import { DEADLINE, OPEN, race } from "./kit/race-fixture";

const GRACE = 86_400n;
/** A race (two price subjects) with the three masks set in its reserve. */
function withMarks(over: Parameters<typeof race>[0], m: { made?: number; stale?: number; exponent?: number } = {}) {
  const cake = race(over);
  const view = new DataView(cake.reserved.buffer, cake.reserved.byteOffset);
  view.setUint32(8, m.made ?? 0, true);
  view.setUint32(12, m.stale ?? 0, true);
  view.setUint32(16, m.exponent ?? 0, true);
  return cake;
}

describe("the liveness masks and what a race lacks", () => {
  test("the masks are read from the reserve at 8, 12 and 16, bit i for subject i", () => {
    expect(liveMarks(withMarks({}, { made: 0b01, stale: 0b10, exponent: 0b11 }))).toEqual({ made: 1, stale: 2, exponent: 3 });
  });

  test("a no-touch race pot lacks one record a price subject, later before the deadline, due inside the grace, lapsed after", () => {
    const cake = race();
    const at = (now: bigint) => liveMissing(cake, now, true).map((m) => [m.subject, m.what, m.window, m.at, m.lastAt]);
    expect(at(DEADLINE - 1n)).toEqual([
      [0, LIVE, "later", DEADLINE, DEADLINE + GRACE],
      [1, LIVE, "later", DEADLINE, DEADLINE + GRACE],
    ]);
    expect(at(DEADLINE).map((x) => x[2])).toEqual(["due", "due"]);
    expect(at(DEADLINE + GRACE).map((x) => x[2])).toEqual(["due", "due"]); // both ends of the window are included
    expect(at(DEADLINE + GRACE + 1n).map((x) => x[2])).toEqual(["lapsed", "lapsed"]);
  });

  test("a subject already made lacks none; a race with a touch, a race on curves, a Cake that is no pot's or not open lack none", () => {
    expect(liveMissing(withMarks({}, { made: 0b01 }), DEADLINE, true).map((m) => m.subject)).toEqual([1]);
    expect(liveMissing(withMarks({}, { made: 0b11 }), DEADLINE, true)).toEqual([]);
    expect(liveMissing(race({ touches: { 0: OPEN + 600n } }), DEADLINE, true)).toEqual([]); // decided by its book
    expect(liveMissing(race({ curves: true }), DEADLINE, true)).toEqual([]);
    expect(liveMissing(race(), DEADLINE, false)).toEqual([]);
    expect(liveMissing(race({ state: 1 }), DEADLINE, true)).toEqual([]);
  });

  test("a percent subject waits for its own baseline (the program refuses the record before it)", () => {
    const cake = race({ fields: [1, 0], targets: [500n, 70_000n], baselines: [] });
    expect(liveMissing(cake, DEADLINE, true).map((m) => [m.subject, m.window])).toEqual([[0, "later"], [1, "due"]]);
    const recorded = race({ fields: [1, 0], targets: [500n, 70_000n], baselines: [0] });
    expect(liveMissing(recorded, DEADLINE, true).map((m) => [m.subject, m.window])).toEqual([[0, "due"], [1, "due"]]);
  });
});

describe("what lets cake_resolve decide a no-touch race", () => {
  test("every subject made, a stale or changed-exponent mark, or the grace over; not while a record is missing inside the grace", () => {
    const now = DEADLINE + 4_000n;
    expect(liveKnown(withMarks({}, { made: 0b01 }), now)).toBe(false);
    expect(liveKnown(withMarks({}, { made: 0b11 }), now)).toBe(true);
    expect(liveKnown(withMarks({}, { made: 0b01, stale: 0b10 }), now)).toBe(true); // a void for one outranks a wait for the other
    expect(liveKnown(withMarks({}, { exponent: 0b01 }), now)).toBe(true);
    expect(liveKnown(race(), DEADLINE + GRACE)).toBe(false);
    expect(liveKnown(race(), DEADLINE + GRACE + 1n)).toBe(true); // MissedWindow: the program voids it
    expect(liveKnown(race({ touches: { 0: OPEN + 600n } }), now)).toBe(true);
    expect(liveKnown(race({ curves: true }), now)).toBe(true);
  });

  test("the race is decidable once its book closed AND liveness is known", () => {
    const closed = DEADLINE + 3_600n;
    expect(raceDecidable(race(), closed)).toBe(false); // the book is closed, no liveness made: the program says NotResolvableYet
    expect(raceDecidable(withMarks({}, { made: 0b11 }), closed)).toBe(true);
    expect(raceDecidable(withMarks({ touches: { 0: OPEN + 600n }, bookClosesAt: OPEN + 660n }), closed)).toBe(true);
    expect(raceDecidable(withMarks({}, { made: 0b11 }), closed - 1n)).toBe(false); // the book still takes touches
    expect(raceDecidable(race(), DEADLINE + GRACE + 1n)).toBe(true);
  });
});

describe("the instruction", () => {
  test("cake_record what 5: one subject's bit, at 0, the proof read-only after the listed slots", async () => {
    const owner = KEY(21);
    const cake = await potCakeAddress(owner);
    const proof = KEY(10);
    const ix = await cakeLiveIx(cake, owner, 1, proof);
    expect(getCakeRecordInstructionDataDecoder().decode(ix.data!)).toMatchObject({ what: 5, subjects: 0b10, at: 0n });
    expect(ix.accounts!.at(-1)).toMatchObject({ address: proof });
    expect(ix.accounts![0]!.address).toBe(cake);
    await expect(cakeLiveIx(KEY(24), owner, 0, proof)).rejects.toThrow(/not pot/);
  });
});
