/**
 * Purpose: prints the compute units of each instruction's valid baseline and the program binary's
 *          size, in the Sprint 03 "Measurements" table's shape (T3). Runs in LiteSVM against
 *          target/deploy/brot_markets.so, so it needs the built binary (integration, not now).
 * Usage:   bun scripts/measure-cu.ts
 * Version: 0.0.5 (Sprint 52, part B: a race's touch, liveness and resolution; 0.0.4, Sprint 49: the pot, section 13; 0.0.3, Sprint 47: kind 19 and the Cake, QUESTION-FORMATS-SPEC section 13; 0.0.2, Sprint 46: kinds 9 and 10)
 * Sprint:  04 (lane F); 46; 47; 49
 */
import { statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { PROGRAM_SO } from "../tests/brot/program";
import { CAKE_CU } from "../tests/brot/questions-cake-cu";
import { GUESS_CU } from "../tests/brot/questions-guess-cu";
import { RESOLVES } from "../tests/brot/questions-clock-cu";
import { POT_CU } from "../tests/brot/questions-pot-cu";
import { RACE_CU } from "../tests/brot/questions-race-cu";
import { send } from "../tests/brot/setup";
import { BASELINES } from "../tests/brot/slot-matrix-fixtures";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
/** AdminInitializeConfig -> admin_initialize_config, the Sprint 03 table's spelling. */
const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const bytes = statSync(join(ROOT, PROGRAM_SO)).size;

const rows: string[] = ["| Instruction (LiteSVM, integrated binary) | Compute units | Binary size |", "|---|---|---|"];
// Sprint 46: kinds 9 and 10's resolutions, against section 13's 60,000 CU (tests/brot/questions-clock-cu.ts).
// Sprint 47: kind 19 and the Cake against their lines (tests/brot/questions-cake-cu.ts).
// Sprint 49: the pot against its lines (tests/brot/questions-pot-cu.ts).
const all = [
  ...Object.entries(BASELINES),
  ...Object.entries(RESOLVES),
  ...Object.entries(CAKE_CU),
  ...Object.entries(POT_CU),
  // Sprint 52: the typed guess (tests/brot/questions-guess-cu.ts); `PotGuessRecount` is in BASELINES.
  ...Object.entries(GUESS_CU),
  // Sprint 52, part B: a race's touch, its liveness at the deadline and its resolution (tests/brot/questions-race-cu.ts).
  ...Object.entries(RACE_CU),
];
for (const [name, make] of all) {
  const { w, ix } = await make();
  const sent = await send(w, [ix]);
  const cu = sent.ok ? sent.computeUnits.toLocaleString("en-US") : `refused (${sent.error})`;
  const label = name.includes(" (") ? name : snake(name);
  rows.push(`| \`${label}\` | ${cu} | ${bytes.toLocaleString("en-US")} bytes |`);
}
console.log(rows.join("\n"));
