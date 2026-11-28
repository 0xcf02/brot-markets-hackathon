/**
 * Purpose: section 13's budget held for kinds 11 to 14 (QUESTION-FORMATS-SPEC): `resolve_campaign` under 60,000 CU on every path
 *          ./questions-pools-cu.ts opens, and the house's OPENING of each kind with the operators' trailer (kind 14's with its
 *          config account) under the proposed 40,000 CU; the least and the greatest of `RUNS` runs (a run draws random addresses,
 *          and a bump search for a PDA costs 1,500 CU a try, so a figure moves by whole tries). Needs the SBF build (the devnet one).
 * Version: 0.2.0 (Sprint 53's fix round: the openings' rows)
 * Sprint:  53 (kinds 11 to 14)
 */
import { describe, expect, test } from "bun:test";

import { POOLS_OPEN_BUDGET, POOLS_OPENS, POOLS_RESOLVE_BUDGET, POOLS_RESOLVES, type Make } from "./questions-pools-cu";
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
  return greatest;
}

describe("kinds 11 to 14: resolve_campaign within section 13's budget", () => {
  for (const [name, make] of Object.entries(POOLS_RESOLVES))
    test(`${name} stays under 60,000 CU`, async () => {
      expect(await measured(name, make)).toBeLessThan(POOLS_RESOLVE_BUDGET);
    }, 120_000);
});

describe("kinds 11 to 14: the house's opening with the operators' trailer within the proposed line", () => {
  for (const [name, make] of Object.entries(POOLS_OPENS))
    test(`${name} stays under 40,000 CU`, async () => {
      expect(await measured(name, make)).toBeLessThan(POOLS_OPEN_BUDGET);
    }, 180_000);
});
