/**
 * Purpose: the lock a stamp makes and F9's first boundary, on Sprint 51's three house demonstrations on DBC curves (fix round,
 *          coordinator M6 and diff audit L2): joins lock at the first stamp recorded for 87 (a race of two curves), 91 (the day
 *          a curve graduates) and 95 (how many of ten graduate), a join made after the stamp's time and before its record
 *          comes back whole at the tally, and 91 refuses a first boundary at or before the opening (answer 0 could never
 *          happen). Needs the SBF build. Filter: `bun test tests/ -t "new stamp rules"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { baker, DAY, graduate, opened } from "./questions-new-stamps-kit";
import { book, closeOut, purse } from "./questions-new-kit";
import { joinPot } from "./questions-pot-flow";
import { expectError, expectOk, now, send, setPriceAccount, setTime } from "./setup";

type Kind = "race" | "when" | "count";
const KINDS: [string, Kind][] = [
  ["87, a race of two curves", "race"],
  ["91, the day a curve graduates", "when"],
  ["95, how many curves graduate", "count"],
];

/** SOL/USD republished at the clock (a join reads it). */
const fresh = (w: Awaited<ReturnType<typeof opened>>["w"]) => {
  const clock = w.client.svm.getClock();
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", {
    publishTime: clock.unixTimestamp - 5n,
    postedSlot: clock.slot,
  });
};

describe("new stamp rules", () => {
  for (const [label, kind] of KINDS) {
    test(`question ${label}: joins lock at the first stamp recorded`, async () => {
      const o = await opened(kind);
      const [a, b] = [await baker(o.w, false), await baker(o.w, false)];
      expectOk(await joinPot(o.w, a, o.at, 0, P.SOL));
      setTime(o.w.client, o.t + 700n);
      fresh(o.w);
      expectOk(await joinPot(o.w, b, o.at, 0, P.SOL));
      expectOk(await graduate(o, 0, o.t + 600n));
      fresh(o.w);
      expectError(await joinPot(o.w, b, o.at, 1, P.SOL), "PotLocked");
    });
  }

  test("question 87: a join after the stamp's time and before its record comes back whole at the tally", async () => {
    const o = await opened("race");
    const [winner, late, early] = [await baker(o.w, false), await baker(o.w, false), await baker(o.w, false)];
    const bakers = [winner, late, early];
    expectOk(await joinPot(o.w, winner, o.at, 1, 2n * P.SOL));
    expectOk(await joinPot(o.w, early, o.at, 2, P.SOL));
    const start = await purse(o.w, false, late.address);
    // Curve 1 graduated at t + 600 and nobody recorded it until t + 700: a join at t + 650 is after the event.
    setTime(o.w.client, o.t + 650n);
    fresh(o.w);
    expectOk(await joinPot(o.w, late, o.at, 2, 5n * P.SOL));
    setTime(o.w.client, o.t + 700n);
    expectOk(await graduate(o, 1, o.t + 600n));
    setTime(o.w.client, book(o.w, o.at).closes);
    expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    expect(readCake(o.w, o.at.cake).winners).toBe(0b010);
    await closeOut(o.w, o.at, bakers, false);
    expect(await purse(o.w, false, late.address)).toBe(start);
  });

  test("a touch names a Pyth subject and a crossing the Clock: a curve's subject is refused for both", async () => {
    const race = await opened("race");
    setTime(race.w.client, race.t + 700n);
    const touch = cakeRecordIx(race.at.cake, race.at.pot, 3, 0b1, [race.list[0]!], race.t + 600n);
    expectError(await send(race.w, [touch]), "BadInstructionData");
    const when = await opened("when");
    expectError(await send(when.w, [cakeRecordIx(when.at.cake, when.at.pot, 4, 0b1, [], 0n)]), "BadInstructionData");
  });

  test("question 91: a first boundary at or before the opening is refused, a later one opens", async () => {
    const t = (await opened("when")).t;
    for (const first of [t - 600n, t - 60n]) {
      const o = await opened("when", { bounds: [first, t + 2n * DAY] });
      expectError(o.at.sent, "AnswerImpossibleAtBirth");
    }
    expectOk((await opened("when", { bounds: [t + 600n, t + 2n * DAY] })).at.sent);
  });

  test("question 91, the 59 seconds: the first boundary is compared with the opening's own time, not the minute it is floored to", async () => {
    // The opening is 37 s into a minute: opens_at is the floored minute, 37 s before the pot exists; created_at is the Clock.
    const into = (w: Parameters<typeof later>[0]) => later(w, (97n - (now(w.client) % 60n)) % 60n || 60n);
    const probe = (await opened("when", { before: into })).t;
    const opens = probe - (probe % 60n);
    expect(probe - opens).toBe(37n);
    // At or before the floored minute, inside the 59 s (a first answer that could never happen), and the Clock itself: refused.
    for (const first of [opens - 60n, opens, opens + 1n, probe - 1n, probe]) {
      const o = await opened("when", { before: into, bounds: [first, probe + 2n * DAY] });
      expectError(o.at.sent, "AnswerImpossibleAtBirth");
    }
    // One second after the opening's own time it opens.
    expectOk((await opened("when", { before: into, bounds: [probe + 1n, probe + 2n * DAY] })).at.sent);
  });
});
