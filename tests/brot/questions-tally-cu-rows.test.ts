/**
 * Purpose: the tally pages the Sprint 54 reviews measured beyond the lane's seven rows, each at its EXACT figure so a change of the
 *          program is seen (the fix round, item 8): today's `TallyLateJoins` with 1, 2, 3 and 5 joins (the like-for-like unit: 566 CU a
 *          further join), the shared page with EVERY join past the knee with Turbo at 2, 3 and 5 joins, the guess's counting page of a
 *          last entry with two joins by the lapse (a price), and the counting page on a counter whose growth passes an `i64` (question 81),
 *          with one join and with two. A row above a line that Ronaldo set (the counting page's 150%, 4,543) or that section 13 holds
 *          (the shared page's 120%, 3,634) is named an OPEN FINDING in its title: it is measured and pinned, never read as a line. Needs the SBF
 *          build. Filter: `bun test tests/ -t "tally page rows"`.
 * Version: 0.1.0
 * Sprint:  54 (the fix round)
 */
import { describe, expect, test } from "bun:test";

import { counterGuessLapse, guessLapse, sharedPastKnee, todaysTally } from "./questions-tally-cu-rows";
import { send } from "./setup";

const RUNS = 3;
type Make = () => Promise<{ w: Parameters<typeof send>[0]; ix: Parameters<typeof send>[1][number] }>;

/** The compute of `RUNS` runs: the least, and whether every run was the same. */
async function measured(make: Make) {
  const units: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { w, ix } = await make();
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(`refused: ${sent.error}`);
    units.push(Number(sent.computeUnits));
  }
  return { least: Math.min(...units), greatest: Math.max(...units) };
}
const WIDE = 2n ** 70n;
const NARROW = 2n ** 62n;

describe("tally page rows: today's TallyLateJoins, the like-for-like unit", () => {
  for (const [joins, figure] of [
    [1, 3029],
    [2, 3595],
    [3, 4160],
    [5, 5291],
  ] as const)
    test(`today's TallyLateJoins with ${joins} join(s) on the page: ${figure} CU`, async () => {
      expect(await measured(() => todaysTally(joins))).toEqual({ least: figure, greatest: figure });
    }, 300_000);
});

describe("tally page rows: the shared page and the guess's counting page", () => {
  for (const [joins, figure] of [
    [2, 5163],
    [3, 6245],
    [5, 8408],
  ] as const)
    test(`OPEN FINDING, above the shared page's 120% line (3,634): ${joins} joins, EVERY join past the knee with Turbo, final by the lapse: ${figure} CU`, async () => {
      expect(await measured(() => sharedPastKnee(joins))).toEqual({ least: figure, greatest: figure });
    }, 300_000);

  test("OPEN FINDING, above the counting page's 150% line (4,543): a price guess, the last entry with two joins, Turbo, past the knee, final by the lapse: 5,599 CU", async () => {
    expect(await measured(() => guessLapse(2))).toEqual({ least: 5599, greatest: 5599 });
  }, 300_000);

  for (const [name, growth, joins, figure] of [
    ["a counter guess, growth 2^62 (64-bit), one join", NARROW, 1, 4520],
    [
      "OPEN FINDING, above the counting page's 150% line (4,543): a counter guess, growth 2^70 (128-bit), one join",
      WIDE,
      1,
      4560,
    ],
    [
      "OPEN FINDING, above the counting page's 150% line (4,543): a counter guess, growth 2^70, two joins",
      WIDE,
      2,
      5641,
    ],
  ] as const)
    test(`${name}, Turbo, past the knee, final by the lapse: ${figure} CU`, async () => {
      expect(await measured(() => counterGuessLapse(growth, joins))).toEqual({ least: figure, greatest: figure });
    }, 300_000);
});
