/**
 * Purpose: the KOLs page's packages (Sprint 36 lane s36f1; decision coverage D-067): level 1's package is 5 Loaf + 1
 *          Batch, as the flows document's §3.11 table says, and it is what the panel starts from for a KOL joining the
 *          Levain; levels 2 and 3 are the ledger's goals' packages (services/ledger/src/levain/goals.ts, read only);
 *          no package passes the configs' ceiling per tier. Filter: `bun test tests/site -t "the KOL's packages"`.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f1
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { grantRefusal, LEVEL_PACKAGES, startingPackage } from "../../app/features/admin/kols/grant";
import { LEVELS } from "../../services/ledger/src/levain/goals";

const FLOWS = readFileSync("docs/technical/V5-MONEY-AND-POINTS-FLOWS.md", "utf8");
const CONFIGS = ["deploy/devnet/init-params.json", "deploy/mainnet/init-params.mainnet.json"].map(
  (p) => JSON.parse(readFileSync(p, "utf8")).limits.creditsMax as number[],
);

describe("the KOL's packages", () => {
  test("level 1 is 5 Loaf + 1 Batch, the flows document's joining package", () => {
    expect(FLOWS).toMatch(/^\| 1 \| 5 Loaf \+ 1 Batch \| Joining the Levain \|$/m);
    expect(LEVEL_PACKAGES[1]).toEqual({ level: 1, loaf: 5, batch: 1, bakery: 0 });
  });

  test("a KOL joining starts at level 1's package; the ledger's suggestion wins when a goal was reached", () => {
    expect(startingPackage(null)).toEqual(LEVEL_PACKAGES[1]!);
    const suggested = { level: 2, loaf: 10, batch: 5, bakery: 1 };
    expect(startingPackage(suggested)).toBe(suggested);
    expect(grantRefusal(true, startingPackage(null))).toBeNull();
  });

  test("levels 2 and 3 are the ledger's packages, and none passes the configs' ceiling", () => {
    for (const l of LEVELS)
      expect(LEVEL_PACKAGES[l.level]).toEqual({ level: l.level, loaf: l.loaf, batch: l.batch, bakery: l.bakery });
    for (const max of CONFIGS)
      for (const pkg of Object.values(LEVEL_PACKAGES))
        expect([pkg.loaf <= max[0]!, pkg.batch <= max[1]!, pkg.bakery <= max[2]!]).toEqual([true, true, true]);
  });
});
