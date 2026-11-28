/**
 * Purpose: section 13's budget held for kinds 11 to 14 (QUESTION-FORMATS-SPEC): `resolve_campaign` under 60,000 CU on every path
 *          ./questions-pools-cu.ts opens, the least and the greatest of `RUNS` runs (a run draws random addresses, and a bump
 *          search for a PDA costs 1,500 CU a try, so a figure moves by whole tries). Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14)
 */
import { describe, expect, test } from "bun:test";

import { POOLS_RESOLVE_BUDGET, POOLS_RESOLVES } from "./questions-pools-cu";
import { send } from "./setup";

const RUNS = 24;

describe("kinds 11 to 14: resolve_campaign within section 13's budget", () => {
  for (const [name, make] of Object.entries(POOLS_RESOLVES))
    test(`${name} stays under 60,000 CU`, async () => {
      const units: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const { w, ix } = await make();
        const sent = await send(w, [ix]);
        if (!sent.ok) throw new Error(`refused: ${sent.error}`);
        units.push(Number(sent.computeUnits));
      }
      const [least, greatest] = [Math.min(...units), Math.max(...units)];
      console.log(`${name}: ${least} CU (least of ${RUNS}), ${greatest} CU (greatest)`);
      expect(greatest).toBeLessThan(POOLS_RESOLVE_BUDGET);
    }, 120_000);
});
