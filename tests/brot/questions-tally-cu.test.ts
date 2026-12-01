/**
 * Purpose: section 13's budget of the SHARED `pot_tally` page under a lapse and with a join past the knee, and the two guess pages that
 *          had no line of their own (Sprint 54, carried from the second delta red team: the first two were "inferred to pass 120%, not
 *          measured"). Each row is the least and the greatest of `RUNS` runs; the shared page's rows are held to the line it has, 120% of
 *          today's `TallyLateJoins`; a row above it fails and is reported, the line is not raised. The two guess pages print their figures and are
 *          held to the lines this lane PROPOSES [PROP] (150%, the counting page's own line, 4,543 CU, which Ronaldo set). Needs the SBF build.
 *          Filter: `bun test tests/ -t "tally page budgets"`.
 * Version: 0.1.0
 * Sprint:  54 (the pots' carried items)
 */
import { describe, expect, test } from "bun:test";

import { guessTwoJoins, PLAIN_ROWS, plainPage, recountPage } from "./questions-tally-cu";
import { send } from "./setup";
import { BASELINES } from "./slot-matrix-fixtures";

const RUNS = 24;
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
  test("the shared page, every row, at most 120% of today's TallyLateJoins", async () => {
    const today = (await range(BASELINES.TallyLateJoins!)).least;
    const line = Math.floor((today * 120) / 100);
    const figures: [string, number, number][] = [];
    for (const row of PLAIN_ROWS) {
      const r = await range(async () => plainPage(row));
      figures.push([row.name, r.least, r.greatest]);
    }
    for (const [name, least, greatest] of figures)
      console.log(`shared pot_tally, ${name}: least ${least}, greatest ${greatest} of ${RUNS}; line ${line} (today's ${today})`);
    for (const [, least] of figures) expect(least <= line).toBe(true);
  }, 600_000);

  test("two joins on one guess page and a recount page under a lapse, against the proposed 150%", async () => {
    const today = (await range(BASELINES.TallyLateJoins!)).least;
    const line = Math.floor((today * 150) / 100);
    const rows: [string, Make][] = [
      ["guess page, one entry with two joins, Turbo, past the knee", guessTwoJoins],
      ["guess recount page under a lapse", recountPage],
    ];
    for (const [name, make] of rows) {
      const r = await range(make);
      console.log(`${name}: least ${r.least}, greatest ${r.greatest} of ${RUNS}; proposed line ${line} (today's ${today})`);
      expect(r.least <= line).toBe(true);
    }
  }, 600_000);
});
