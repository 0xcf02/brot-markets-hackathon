/**
 * Purpose: section 13's budgets for the pot's settlement (QUESTION-FORMATS-SPEC 1.0.5; Sprint 50's item 5), each the least
 *          of `RUNS` runs of the pot's instruction against the least of `RUNS` of today's twin on the same shape (an
 *          address that takes one more bump try costs about 1,500 CU, so one run is noise): `pot_tally` of a page of
 *          one join against `tally_late_joins` plus 20%, `pot_finalize` against `finalize_campaign` plus 20% (Ronaldo, 2026-11-26: the
 *          snapshot's parts are held as today's `check_snapshot` holds them) and `pot_settle_entry` against `settle_entry` plus 10%. A figure above its line is a stop condition. The figures print.
 *          Needs the SBF build. Filter: `bun test tests/ -t "pot settlement budgets"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";

import { BASELINES_50 } from "./slot-matrix-fixtures-50";
import { BASELINES } from "./slot-matrix-fixtures";
import { send } from "./setup";

const RUNS = 24;

async function least(make: () => Promise<{ w: Parameters<typeof send>[0]; ix: Parameters<typeof send>[1][number] }>) {
  const units: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { w, ix } = await make();
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(`refused: ${sent.error}`);
    units.push(Number(sent.computeUnits));
  }
  return Math.min(...units);
}

const PAIRS = [
  ["pot_tally (a page of one join)", "PotTally", "TallyLateJoins", 120],
  ["pot_finalize", "PotFinalize", "FinalizeCampaign", 120],
  ["pot_settle_entry", "PotSettleEntry", "SettleEntry", 110],
] as const;

describe("pot settlement budgets", () => {
  for (const [label, pot, today, percent] of PAIRS) {
    test(`${label} is at most ${percent}% of today's ${today}`, async () => {
      const [mine, theirs] = [await least(BASELINES_50[pot]!), await least(BASELINES[today]!)];
      console.log(`${label}: ${mine} CU, today's ${theirs} CU, line ${Math.floor((theirs * percent) / 100)} CU`);
      expect(mine * 100 <= theirs * percent).toBe(true);
    }, 300_000);
  }
});
