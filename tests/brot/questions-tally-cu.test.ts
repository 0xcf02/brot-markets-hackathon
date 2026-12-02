/**
 * Purpose: section 13's budget of the SHARED `pot_tally` page under a lapse and with a join past the knee, and the two guess pages that
 *          had no line of their own (Sprint 54, carried from the second delta red team: the first two were "inferred to pass 120%, not
 *          measured"). Each row is the least and the greatest of `RUNS` runs and is PINNED at its exact figure, so a change of the program
 *          moves it and is looked at. The lines are the ones section 13 holds: the shared page's 120% of today's `TallyLateJoins`
 *          (3,634 CU) and the counting page's 150% (4,543 CU, Ronaldo's). A row above its line is named an OPEN FINDING in its title: it is
 *          reported, the line is not raised, and the figure is NOT a line (no line has been approved above either). Neither "proposed"
 *          figure of the first build (5,603 and 3,634 for the two guess pages) is asserted against: nobody approved them. The baseline
 *          row measures 3,618 CU here (section 13 records 3,599 from Sprint 52: another test's world). Needs the SBF build.
 *          Filter: `bun test tests/ -t "tally page budgets"`.
 * Version: 0.2.0 (the fix round: exact figures, the findings named; 0.1.0)
 * Sprint:  54 (the pots' carried items)
 */
import { describe, expect, test } from "bun:test";

import { guessTwoJoins, PLAIN_ROWS, plainPage, recountPage } from "./questions-tally-cu";
import { send } from "./setup";
import { BASELINES } from "./slot-matrix-fixtures";

const RUNS = 24;
/** Each shared-page row's exact figure on this build; the rows above the 120% line (3,634 CU) are OPEN FINDINGS. */
const SHARED: [string, number][] = [
  ["one join on the plateau, the team's confirm (the baseline row)", 3618],
  ["one join, Turbo on it", 3621],
  ["one join, final by the lapse of the review window", 3761],
  ["one join one second past the knee of the entry period", 3936],
  ["one join, Turbo, past the knee, final by the lapse", 4082],
  ["two joins on one page, plateau, the team's confirm", 4378],
  ["two joins, the second past the knee, Turbo, final by the lapse", 4845],
];
type Make = () => Promise<{ w: Parameters<typeof send>[0]; ix: Parameters<typeof send>[1][number] }>;

/** The least and the greatest compute of `RUNS` runs. */
async function range(make: Make) {
  const units: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { w, ix } = await make();
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(`refused: ${sent.error}`);
    units.push(Number(sent.computeUnits));
  }
  return { least: Math.min(...units), greatest: Math.max(...units) };
}

describe("tally page budgets", () => {
  test("today's TallyLateJoins with one join is 3,029 CU, so the shared page's 120% line is 3,634 and the counting page's 150% line is 4,543", async () => {
    const today = await range(BASELINES.TallyLateJoins!);
    expect(today).toEqual({ least: 3029, greatest: 3029 });
    expect([Math.floor((3029 * 120) / 100), Math.floor((3029 * 150) / 100)]).toEqual([3634, 4543]);
  }, 600_000);

  test("the shared page, every row at its exact figure: five rows are OPEN FINDINGS above the 120% line (3,634 CU), the line not raised", async () => {
    const line = 3634;
    const figures: [string, number][] = [];
    for (const row of PLAIN_ROWS) {
      const r = await range(async () => plainPage(row));
      console.log(`shared pot_tally, ${row.name}: least ${r.least}, greatest ${r.greatest} of ${RUNS}; line ${line}`);
      expect(r.least).toBe(r.greatest);
      figures.push([row.name, r.least]);
    }
    expect(figures).toEqual(SHARED);
    expect(figures.filter(([, least]) => least > line).length).toBe(5);
  }, 600_000);

  test("OPEN FINDING: a guess page of one entry with two joins is 5,456 CU, above the counting page's 150% line (4,543); the recount page under a lapse is 3,298 CU", async () => {
    expect(await range(guessTwoJoins)).toEqual({ least: 5456, greatest: 5456 });
    expect(await range(recountPage)).toEqual({ least: 3298, greatest: 3298 });
  }, 600_000);
});
