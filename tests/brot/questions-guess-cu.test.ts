/**
 * Purpose: section 13's budgets for the typed guess (QUESTION-FORMATS-SPEC 1.0.6; Sprint 52), each the least of `RUNS` runs
 *          of the instruction (the greatest moves with random addresses by 1,500 CU a bump try): a guess's `pot_join` against
 *          today's join + 15%, a `pot_tally` page that counts the last entry and takes the verdict against its OWN line,
 *          150% of today's tally (3,029 CU, a line of 4,543; the shared page uses 3,599 of the 120% line's 3,634 and counting plus the
 *          verdict is 207 CU more) [FD 2026-11-29]: measured on the rows of `COUNTING_BRANCHES` (the four ways such a page can end, each
 *          also with Turbo on the entry counted last, then a guess below the measured value, a pot final by a lapse, an entry joined
 *          past the knee, all three together, and the three together on a longer question; ./questions-guess-cu-rows.ts) and held
 *          to the DEAREST OF THOSE ROWS. That is not a proven ceiling: the greatest page the second delta red team built is
 *          4,534 CU, and the line leaves 9 CU above it. A grid whose largest point is not an i64 is refused at the opening, so a
 *          GUESS is always a 64-bit one; a price's measured value is too, so the wide-distance page cannot exist on a price (a counter's growth can
 *          pass an i64: question 81, measured in ./questions-counters-wide.test.ts as a figure). `pot_finalize` of a guess against today's + 20%, `cake_resolve` of a guess and
 *          `pot_guess_recount` against the ten-subject line (120,000; the recount has none of its own). Printed so the report can
 *          quote them. Needs the SBF build. The worlds are ./questions-guess-cu.ts's.
 * Version: 0.1.2 (Sprint 53, the train: the line at 150% on the rows the eight did not build; 0.1.1)
 * Sprint:  52 (the typed guess)
 */
import { describe, expect, test } from "bun:test";

import { COUNTING_BRANCHES, COUNTING_PAGE, countingPage, DEAREST, GUESS_CU } from "./questions-guess-cu";
import { E8, readPot, readPotEntry } from "./questions-pot-kit";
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
// plus taking the verdict is 207 CU more, so no saving in the guess's own logic reaches 120%. Set at 134% on 2026-11-29
// (4,058 CU) on a table that missed the pages a guess below the measured value, a pot final by a lapse and an entry joined
// past the knee make; raised to 150% [FD 2026-11-29, Ronaldo: "Vai de 1 (subir a linha do teste para 150% / 4.543 CU e incluir
// os tres casos que faltavam). Nao mexe no programa"]: the second delta red team's greatest page is 4,534 CU. The opening
// refuses a grid past 64 bits (`pot_guess_narrow`), so no wide-distance page can be asked for on a price (a counter's, ./questions-counters-wide.test.ts).
const COUNTING_PAGE_OWN_PERCENT = 150;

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

  // The counting page: every row of COUNTING_BRANCHES, the least and the greatest of RUNS runs, and the DEAREST of those rows
  // against the page's own line. The line exists only because the page is above the ordinary 120%: when the dearest row comes
  // to 120% or less, the last expectation fails so that the special line is removed (the row goes back to 120).
  test(`${COUNTING_PAGE}: the dearest of its ${COUNTING_BRANCHES.length} rows is at most ${COUNTING_PAGE_OWN_PERCENT}% of today's TallyLateJoins`, async () => {
    const theirs = await least(BASELINES.TallyLateJoins!);
    const dearest: number[] = [];
    for (const branch of COUNTING_BRANCHES) {
      const units: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const { w, at, entry, before, ix } = await countingPage(branch);
        const sent = await send(w, [ix]);
        if (!sent.ok) throw new Error(`refused: ${sent.error}`);
        units.push(Number(sent.computeUnits));
        // The page measured is the row it names: how the pot became final, when and what the entry guessed, what it carries.
        const last = readPotEntry(w, entry);
        expect([
          before.finalAt === 0n,
          before.contest,
          BigInt(last.weighted) < BigInt(last.amount),
          BigInt(last.turbo) > 0n,
        ]).toEqual([
          (branch.ending ?? "confirm") !== "confirm",
          branch.ending === "contest1" ? 1 : 0,
          branch.knee === true,
          branch.turbo,
        ]);
        if (branch.last !== undefined) expect(BigInt(last.guess)).toBe(branch.last * E8);
        // And the branch it names: where the pass ended, which radii it carried, how the entry was marked.
        const pot = readPot(w, at.pot);
        expect([
          Number(pot.guess_state),
          Number(pot.guess_flags) & 6,
          Number(readPotEntry(w, entry).flags) & 12,
        ]).toEqual([branch.after.state, branch.after.flags, branch.after.entry]);
      }
      dearest.push(Math.min(...units));
      console.log(
        `${COUNTING_PAGE} ${branch.name}: ${Math.min(...units)} CU least, ${Math.max(...units)} CU greatest of ${RUNS}`,
      );
    }
    const line = Math.floor((theirs * COUNTING_PAGE_OWN_PERCENT) / 100);
    console.log(`${COUNTING_PAGE}: dearest row ${Math.max(...dearest)} CU, today's ${theirs} CU, line ${line} CU`);
    // measure-cu prints the row GUESS_CU names (DEAREST): it must be the dearest of the rows.
    expect(dearest[COUNTING_BRANCHES.indexOf(DEAREST)]).toBe(Math.max(...dearest));
    expect(Math.max(...dearest) * 100 <= theirs * COUNTING_PAGE_OWN_PERCENT).toBe(true);
    expect(Math.max(...dearest) * 100 > theirs * 120).toBe(true);
  }, 600_000);

  for (const label of ["guess cake_resolve", "guess pot_guess_recount"]) {
    test(`${label} is under 120,000 CU`, async () => {
      const mine = await least(GUESS_CU[label]!);
      console.log(`${label}: ${mine} CU (least of ${RUNS}), line 120000 CU`);
      expect(mine <= 120_000).toBe(true);
    }, 300_000);
  }
});
