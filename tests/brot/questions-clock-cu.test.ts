/**
 * Purpose: section 13's budget held (QUESTION-FORMATS-SPEC 1.0.2): `resolve_campaign` of kinds 9 and 10 under 60,000
 *          CU on every path ./questions-clock-cu.ts opens, each resolving as it names. Needs the SBF build (the devnet
 *          one). `BROT_PRINT_CU=1` prints the table the session log carries; scripts/measure-cu.ts prints it too.
 * Version: 0.1.0
 * Sprint:  46 (the Clock and stake-share kinds)
 */
import { describe, expect, test } from "bun:test";

import { RESOLVE_BUDGET, RESOLVES } from "./questions-clock-cu";
import { expectOk, send } from "./setup";

describe("kinds 9 and 10: resolve_campaign within section 13's budget", () => {
  for (const [name, make] of Object.entries(RESOLVES))
    test(`${name} stays under 60,000 CU`, async () => {
      const { w, ix } = await make();
      const sent = expectOk(await send(w, [ix]));
      expect(Number(sent.computeUnits)).toBeLessThan(RESOLVE_BUDGET);
      if (process.env.BROT_PRINT_CU === "1") console.log(`${sent.computeUnits} CU  ${name}`);
    });
});
