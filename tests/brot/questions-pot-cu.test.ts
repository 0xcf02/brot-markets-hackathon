/**
 * Purpose: section 13's budgets for the pot, and section 8.2's transaction sizes on the real instructions
 *          (QUESTION-FORMATS-SPEC 1.0.5): each measured instruction under its line (./questions-pot-cu.ts), `pot_join`
 *          at most today's join plus 15% in SOL and in USDC, a pot's opening on every path (paid, credit, house), in
 *          SOL and in USDC, at ten counter subjects' size at most 1,232 bytes (the transaction kit), and one
 *          `pot_reread` page. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "pot budgets"`;
 *          `BROT_PRINT_SIZES=1` prints the figures the session log carries.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";

import { POT_BUDGETS, POT_CU, potJoins, EIGHT, todaysJoin } from "./questions-pot-cu";
import { ask, openerOf, potOpenIx, potWorld, type Path } from "./questions-pot-kit";
import { send } from "./setup";
import { LIMIT, size } from "./tx-size-kit";

const print = process.env.BROT_PRINT_SIZES === "1";

describe("pot budgets", () => {
  for (const [name, make] of Object.entries(POT_CU)) {
    const line = POT_BUDGETS[name as keyof typeof POT_BUDGETS];
    test(`${name} stays under ${line.toLocaleString("en-US")} CU`, async () => {
      const { w, ix } = await make();
      const sent = await send(w, [ix]);
      if (!sent.ok) throw new Error(`${name}: ${sent.error}\n${sent.logs.join("\n")}`);
      if (print) console.log(`${String(sent.computeUnits).padStart(7)} CU  ${name}`);
      expect(Number(sent.computeUnits)).toBeLessThanOrEqual(line);
    });
  }

  test("pot_join stays under today's join plus 15%, a first join and a later one, in SOL and in USDC", async () => {
    const today = await todaysJoin();
    for (const usdc of [false, true]) {
      const joins = await potJoins(usdc);
      const line = Math.ceil((usdc ? today.usdc : today.sol) * 1.15);
      if (print) console.log(`${joins.first} / ${joins.later} CU  pot_join ${usdc ? "USDC" : "SOL"}, line ${line}`);
      expect(joins.first).toBeLessThanOrEqual(line);
      expect(joins.later).toBeLessThanOrEqual(line);
    }
  }, 120_000);

  test("every pot opening, on three prices and on eight, in SOL and USDC, fits 1,232 bytes", async () => {
    const w = await potWorld();
    const paths: Path[] = ["paid", "credit", "house"];
    for (const feeds of [["BTC", "SOL", "ETH"] as const, EIGHT]) {
      for (const usdc of [false, true]) {
        for (const path of paths) {
          const ix = await potOpenIx(w, ask(w, { feeds, usdc }), path);
          const bytes = await size([ix], openerOf(w, path));
          if (print)
            console.log(`${String(bytes).padStart(5)} bytes  ${path} ${usdc ? "USDC" : "SOL"} ${feeds.length}`);
          expect(bytes).toBeLessThanOrEqual(LIMIT);
        }
      }
    }
  });
});
