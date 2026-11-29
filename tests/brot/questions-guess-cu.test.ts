/**
 * Purpose: section 13's budgets for the typed guess (QUESTION-FORMATS-SPEC 1.0.5; Sprint 52), each the least of `RUNS` runs
 *          of the instruction (the greatest moves with random addresses by 1,500 CU a bump try): a guess's `pot_join` against
 *          today's join + 15%, a `pot_tally` page that counts the last entry and takes the verdict against its OWN line,
 *          134% of today's tally (3,029 CU, a line of 4,058; the shared page uses 3,599 of the 120% line's 3,634 and counting plus the
 *          verdict is 207 CU more) [FD 2026-11-29]: measured on the four ways such a page can end, each also with Turbo on the entry counted
 *          last (`COUNTING_BRANCHES`, red team M2 and M1 of Sprint 53, decisions D13 and D28; a grid whose largest point is not an i64 is refused
 *          at the opening, so the wide-distance page cannot exist) and held to the WORST, since a hostile claim chooses the dearest, `pot_finalize` of a guess against today's + 20%, `cake_resolve` of a guess and `pot_guess_recount` against the
 *          ten-subject line (120,000; the recount has none of its own). Printed so the report can quote them. Needs the SBF
 *          build. The worlds are ./questions-guess-cu.ts's.
 * Version: 0.1.1 (Sprint 53, the train: the line at 134%, the Turbo rows; 0.1.0)
 * Sprint:  52 (the typed guess)
 */
import { describe, expect, test } from "bun:test";

import { COUNTING_BRANCHES, COUNTING_PAGE, countingPage, GUESS_CU } from "./questions-guess-cu";
import { readPot, readPotEntry } from "./questions-pot-kit";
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

// The counting page's own line [FD 2026-11-27, Ronaldo: "Vai de opcao 1: cria a linha propria de ~3.900 CU para o palpite
// no teste de orcamento do pot_tally"]: the non-guess page already uses 3,599 of the 120% line (3,634) and counting an entry
// plus taking the verdict is 207 CU more, so no saving in the guess's own logic reaches 120%. Raised to 134% [FD 2026-11-29,
// Ronaldo: "Vai de A (134% / 4.058 CU com a checagem de 64 bits na abertura)"]: the worst page is an entry with Turbo, and the
// opening refuses a grid past 64 bits (`pot_guess_narrow`), so no wide-distance page can be asked for.
const COUNTING_PAGE_OWN_PERCENT = 134;

const AGAINST = [
  ["guess pot_join", "UserJoinCampaign", 115],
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

  // The counting page: each of the ways its last page can end (four, each with and without Turbo), the least and the greatest of RUNS runs, and the WORST
  // against the page's own line. The line exists only because the page is above the ordinary 120%: when the worst branch comes
  // to 120% or less, the last expectation fails so that the special line is removed (the row goes back to 120).
  test(`${COUNTING_PAGE}: the worst of its eight branches is at most ${COUNTING_PAGE_OWN_PERCENT}% of today's TallyLateJoins`, async () => {
    const theirs = await least(BASELINES.TallyLateJoins!);
    const worst: number[] = [];
    for (const branch of COUNTING_BRANCHES) {
      const units: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const { w, at, entry, ix } = await countingPage(branch);
        const sent = await send(w, [ix]);
        if (!sent.ok) throw new Error(`refused: ${sent.error}`);
        units.push(Number(sent.computeUnits));
        // The page measured is the branch it names: where the pass ended, which radii it carried, how the entry was marked.
        const pot = readPot(w, at.pot);
        expect([
          Number(pot.guess_state),
          Number(pot.guess_flags) & 6,
          Number(readPotEntry(w, entry).flags) & 12,
        ]).toEqual([branch.after.state, branch.after.flags, branch.after.entry]);
      }
      worst.push(Math.min(...units));
      console.log(
        `${COUNTING_PAGE} ${branch.name}: ${Math.min(...units)} CU least, ${Math.max(...units)} CU greatest of ${RUNS}`,
      );
    }
    const line = Math.floor((theirs * COUNTING_PAGE_OWN_PERCENT) / 100);
    console.log(`${COUNTING_PAGE}: worst branch ${Math.max(...worst)} CU, today's ${theirs} CU, line ${line} CU`);
    expect(Math.max(...worst) * 100 <= theirs * COUNTING_PAGE_OWN_PERCENT).toBe(true);
    expect(Math.max(...worst) * 100 > theirs * 120).toBe(true);
  }, 600_000);

  for (const label of ["guess cake_resolve", "guess pot_guess_recount"]) {
    test(`${label} is under 120,000 CU`, async () => {
      const mine = await least(GUESS_CU[label]!);
      console.log(`${label}: ${mine} CU (least of ${RUNS}), line 120000 CU`);
      expect(mine <= 120_000).toBe(true);
    }, 300_000);
  }
});
