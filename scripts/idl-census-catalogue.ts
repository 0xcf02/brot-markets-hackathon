// Purpose: rebuild the IDL census's catalogue by category for one dated run, without reading the chain again:
//          `bun run scripts/idl-census-catalogue.ts [date = today, UTC]` reads
//          knowledge-base/tecnologia/idl-census/<date>/programs.json and target/idl-census/<date>/idls/, and writes
//          catalogue.md beside the report. The census itself (scripts/idl-census.ts) writes it at the end of a run.
// Version: 0.0.1
// Sprint:  none (research, 2026-11-15: the founder's catalogue of programs and questions)

import { existsSync } from "node:fs";
import { join } from "node:path";

import { writeCatalogue } from "./idl-census/catalogue";

const date = process.argv[2] ?? new Date().toISOString().slice(0, 10);
const outDir = join("knowledge-base", "tecnologia", "idl-census", date);
const rawDir = join("target", "idl-census", date, "idls");
for (const needed of [join(outDir, "programs.json"), rawDir]) {
  if (!existsSync(needed)) throw new Error(`${needed} is missing: run scripts/idl-census.ts for ${date} first`);
}
console.log(`wrote ${writeCatalogue(outDir, rawDir)}`);
