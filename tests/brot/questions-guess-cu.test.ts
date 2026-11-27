/**
 * Purpose: section 13's budgets for the typed guess (QUESTION-FORMATS-SPEC 1.0.5; Sprint 52), each the least of `RUNS` runs
 *          of the instruction (the greatest moves with random addresses by 1,500 CU a bump try): a guess's `pot_join` against
 *          today's join + 15%, a `pot_tally` page that counts the last entry and takes the verdict against today's tally +
 *          20%, `pot_finalize` of a guess against today's + 20%, `cake_resolve` of a guess and `pot_guess_recount` against the
 *          ten-subject line (120,000; the recount has none of its own). Printed so the report can quote them. Needs the SBF
 *          build. The worlds are ./questions-guess-cu.ts's.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess)
 */
import { describe, expect, test } from "bun:test";

import { GUESS_CU } from "./questions-guess-cu";
import { send } from "./setup";
import { BASELINES } from "./slot-matrix-fixtures";

const RUNS = 24;

type Make = () => Promise<{ w: Parameters<typeof send>[0]; ix: Parameters<typeof send>[1][number] }>;
async function least(make: Make) {
  const units: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { w, ix } = await make();
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(`refused: ${sent.error}`);
    units.push(Number(sent.computeUnits));
  }
  return Math.min(...units);
}

const AGAINST = [
  ["guess pot_join", "UserJoinCampaign", 115],
  ["guess pot_tally (a page that counts the last entry and takes the verdict)", "TallyLateJoins", 120],
  ["guess pot_finalize", "FinalizeCampaign", 120],
] as const;

describe("guess budgets", () => {
  for (const [label, today, percent] of AGAINST) {
    test(`${label} is at most ${percent}% of today's ${today}`, async () => {
      const [mine, theirs] = [await least(GUESS_CU[label]!), await least(BASELINES[today]!)];
      console.log(
        `${label}: ${mine} CU (least of ${RUNS}), today's ${theirs} CU, line ${Math.floor((theirs * percent) / 100)} CU`,
      );
      expect(mine * 100 <= theirs * percent).toBe(true);
    }, 300_000);
  }

  for (const label of ["guess cake_resolve", "guess pot_guess_recount"]) {
    test(`${label} is under 120,000 CU`, async () => {
      const mine = await least(GUESS_CU[label]!);
      console.log(`${label}: ${mine} CU (least of ${RUNS}), line 120000 CU`);
      expect(mine <= 120_000).toBe(true);
    }, 300_000);
  }
});
