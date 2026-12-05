/**
 * Purpose: section 13's budget held for kinds 11 to 15, 17 and 18 (QUESTION-FORMATS-SPEC): `resolve_campaign` under 60,000 CU on
 *          every path ./questions-pools-cu.ts opens, and the house's OPENING of each kind with the operators' trailer (kind 14's
 *          with its config account) under Ronaldo's line of 24,000 CU on the CU less 1,500 for each failed bump try of the PDAs
 *          the opening searches, counted from the ids (a run draws random addresses, and a bump search costs 1,500 CU a try, so the
 *          raw figure moves by whole tries; in SOL the CU less the tries is the same in every run, in USDC it still moves; the raw and the adjusted least and greatest are printed). Needs the SBF build (the devnet one).
 * Version: 0.3.0 (Sprint 54's fix round: the line back at 24,000 and the tries counted; 0.2.1, Sprint 53's fix round: the openings' rows)
 * Sprint:  53 (kinds 11 to 14), 54
 */
import { describe, expect, test } from "bun:test";

import {
  BUMP_TRY_CU,
  POOLS_OPEN_FLOOR_BUDGET,
  POOLS_OPENS,
  POOLS_RESOLVE_BUDGET,
  POOLS_RESOLVES,
  type Make,
} from "./questions-pools-cu";
import { send } from "./setup";

const RUNS = 24;

/** The raw and the adjusted (CU less the failed tries) compute units of `RUNS` fresh worlds, each sending the instruction `make` builds. */
async function measured(name: string, make: Make) {
  const units: number[] = [];
  const adjusted: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const { w, ix, tries } = await make();
    const sent = await send(w, [ix]);
    if (!sent.ok) throw new Error(`refused: ${sent.error}`);
    units.push(Number(sent.computeUnits));
    adjusted.push(Number(sent.computeUnits) - BUMP_TRY_CU * (tries ?? 0));
  }
  const [least, greatest] = [Math.min(...units), Math.max(...units)];
  const [floor, floorGreatest] = [Math.min(...adjusted), Math.max(...adjusted)];
  console.log(
    `${name}: ${least} CU (least of ${RUNS}), ${greatest} CU (greatest); less the failed tries ${floor} (least), ${floorGreatest} (greatest)`,
  );
  return { least, greatest, floor, floorGreatest };
}

describe("kinds 11 to 15, 17 and 18: resolve_campaign within section 13's budget", () => {
  for (const [name, make] of Object.entries(POOLS_RESOLVES))
    test(`${name} stays under 60,000 CU`, async () => {
      expect((await measured(name, make)).greatest).toBeLessThan(POOLS_RESOLVE_BUDGET);
    }, 120_000);
});

// An opening costs a floor plus 1,500 CU for each failed bump try of the PDAs it searches (the campaign, its vault, the question
// marker, in USDC the vault's token account). The tries are counted from the ids, so the line holds on the CU less them: the same
// question needs the same tries in every run, and a question's address no longer decides whether a row fits.
describe("kinds 11 to 15, 17 and 18: the house's opening with the operators' trailer, its cost within the line", () => {
  for (const [name, make] of Object.entries(POOLS_OPENS))
    test(`${name}: the CU less the failed tries stays under ${POOLS_OPEN_FLOOR_BUDGET.toLocaleString("en-US")} in all ${RUNS} runs`, async () => {
      const { floor, floorGreatest } = await measured(name, make);
      expect(floorGreatest).toBeLessThan(POOLS_OPEN_FLOOR_BUDGET);
      // In SOL the count is exact: every run of a row costs the same once its tries are taken off. In USDC the token program's own
      // cost also moves from run to run by amounts that are not whole tries, so only the line is held there.
      if (name.endsWith("SOL)")) expect(floorGreatest).toBe(floor);
    }, 180_000);
});
