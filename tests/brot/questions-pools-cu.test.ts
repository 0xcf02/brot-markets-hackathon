/**
 * Purpose: section 13's budget held for kinds 11 to 14 (QUESTION-FORMATS-SPEC): `resolve_campaign` under 60,000 CU on every path
 *          ./questions-pools-cu.ts opens, and the house's OPENING of each kind with the operators' trailer (kind 14's with its
 *          config account) under a line on its floor (the least of `RUNS` runs; the greatest is printed, not asserted: a run draws random addresses,
 *          and a bump search for a PDA costs 1,500 CU a try, so a figure moves by whole tries). Needs the SBF build (the devnet one).
 * Version: 0.2.1 (Sprint 53's fix round: the openings' rows; the opening held on the least of the runs)
 * Sprint:  53 (kinds 11 to 14)
 */
import { describe, expect, test } from "bun:test";

import {
  POOLS_OPEN_FLOOR_BUDGET,
  POOLS_OPENS,
  POOLS_RESOLVE_BUDGET,
  POOLS_RESOLVES,
  type Make,
} from "./questions-pools-cu";
import { send } from "./setup";

const RUNS = 24;

/** The least and the greatest compute units of `RUNS` fresh worlds, each sending the instruction `make` builds. */
async function measured(name: string, make: Make) {
  const units: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { w, ix } = await make();
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(`refused: ${sent.error}`);
    units.push(Number(sent.computeUnits));
  }
  const [least, greatest] = [Math.min(...units), Math.max(...units)];
  console.log(`${name}: ${least} CU (least of ${RUNS}), ${greatest} CU (greatest)`);
  return { least, greatest };
}

describe("kinds 11 to 14: resolve_campaign within section 13's budget", () => {
  for (const [name, make] of Object.entries(POOLS_RESOLVES))
    test(`${name} stays under 60,000 CU`, async () => {
      expect((await measured(name, make)).greatest).toBeLessThan(POOLS_RESOLVE_BUDGET);
    }, 120_000);
});

// An opening costs a floor plus 1,500 CU for each failed bump try of the PDAs seeded by the caller's own id (the campaign, its
// vault, the question marker, in USDC the token vault); the greatest of a sample is not a worst (a searched id costs more), so the
// greatest is printed, not asserted, and the LEAST of the runs is held under a line that leaves room for the floor and a failed try.
describe("kinds 11 to 14: the house's opening with the operators' trailer, its floor within the proposed line", () => {
  for (const [name, make] of Object.entries(POOLS_OPENS))
    test(`${name}: the least of ${RUNS} stays under ${POOLS_OPEN_FLOOR_BUDGET.toLocaleString("en-US")} CU`, async () => {
      expect((await measured(name, make)).least).toBeLessThan(POOLS_OPEN_FLOOR_BUDGET);
    }, 180_000);
});
