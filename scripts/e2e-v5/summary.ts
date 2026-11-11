/**
 * Purpose: the v5 pass's numbers for the report (Sprint 36 lane s36b): per journey the steps that work, fail or differ,
 *          the money checks that hold and those that do not (each failing one with its numbers), the requests the
 *          browser tried off the machine and the pages' own errors, read from the run folder's JSON lines.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 *
 * Usage: bun scripts/e2e-v5/summary.ts <run folder>
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: summary.ts <run folder>");
const lines = (file: string): Record<string, string | boolean>[] =>
  existsSync(join(dir, file))
    ? readFileSync(join(dir, file), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
const results = lines("results.jsonl");
const by = new Map<string, Record<string, number>>();
for (const r of results) {
  const row = by.get(r.journey as string) ?? {};
  row[r.verdict as string] = (row[r.verdict as string] ?? 0) + 1;
  by.set(r.journey as string, row);
}
for (const [journey, counts] of by) console.log(`${journey}: ${JSON.stringify(counts)}`);
const total = (v: string) => results.filter((r) => r.verdict === v).length;
console.log(
  `steps: ${total("works")} works, ${total("fails")} fails, ${total("differs")} differs, ${total("not-run")} not run`,
);
for (const r of results.filter((r) => r.verdict !== "works"))
  console.log(`  ${r.verdict} [${r.journey}] ${r.step}: ${r.note}`);
const money = lines("money.jsonl");
console.log(`money: ${money.filter((m) => m.ok).length} hold, ${money.filter((m) => !m.ok).length} do not`);
for (const m of money.filter((m) => !m.ok)) console.log(`  ${m.what}: want ${m.want}, got ${m.got} (diff ${m.diff})`);
console.log(
  `off-machine requests aborted: ${lines("outside.jsonl").length}; page errors: ${lines("console.jsonl").length}`,
);
