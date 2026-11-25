/**
 * Purpose: the on-chain snapshot and payouts equal Sprint 48's vectors to the unit (QUESTION-FORMATS-SPEC 1.0.5 section
 *          15; the sprint's item 4): rows of `tests/vectors/pot-vectors.csv` (the named ones and every 15th random one)
 *          replayed through the binary (`./questions-pot-vector-replay.ts`). Needs the SBF build. Filter:
 *          `bun test tests/ -t "pot vectors"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { readFileSync } from "node:fs";

import { describe, expect, test } from "bun:test";

import { replay } from "./questions-pot-vector-replay";

const all = readFileSync("tests/vectors/pot-vectors.csv", "utf8")
  .split("\n")
  .filter((l) => l.startsWith("pot,"));
const rows = all.filter((l, i) => !l.includes(",ERR:") && (!l.startsWith("pot,random") || i % 15 === 0));

describe("pot vectors", () => {
  test(`${rows.length} rows of pot-vectors.csv replayed through the binary equal the oracle to the unit`, async () => {
    expect(rows.length > 100).toBe(true);
    let replayed = 0;
    for (const line of rows) {
      try {
        replayed += (await replay(line)) ? 1 : 0;
      } catch (error) {
        console.error((error as Error).stack);
        throw new Error(`row ${line.slice(0, 80)}: ${(error as Error).message}`);
      }
    }
    console.log(`pot vectors: ${replayed} of ${rows.length} rows replayed through the binary`);
    expect(replayed > 100).toBe(true);
  }, 900_000);
});
