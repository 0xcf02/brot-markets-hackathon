/**
 * Purpose: the regression proof's two capture sets in tests/fixtures (Sprint 48, Sprint 47's open item): before a new
 *          capture is written, the latest set (`campaigns-v5-<address>.bin`, campaigns-v5.json) becomes the previous
 *          one (`previous-campaigns-v5-…`), its index.json entries renamed with it and the set before it dropped;
 *          after the new capture is written, a previous file identical to the latest's for the same account is
 *          dropped, so it is kept once, under the latest's name (tests/brot/regression-v5-capture.ts reads it there
 *          and still holds it to the previous record's hash).
 * Version: 0.1.0
 * Sprint:  48 (lane qp)
 */
import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

export const LATEST = { prefix: "campaigns-v5-", record: "campaigns-v5.json" } as const;
export const PREVIOUS = { prefix: "previous-campaigns-v5-", record: "previous-campaigns-v5.json" } as const;

type Index = Record<string, { length: number; sha256: string } & Record<string, unknown>>;

const binsOf = (dir: string, prefix: string) =>
  readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith(".bin"));

/** The latest set becomes the previous one; the previous one is dropped. `index` is index.json's, edited in place. */
export function keepLatestAsPrevious(dir: string, index: Index) {
  for (const name of Object.keys(index).filter((n) => n.startsWith(PREVIOUS.prefix))) delete index[name];
  for (const file of binsOf(dir, PREVIOUS.prefix)) rmSync(join(dir, file));
  if (existsSync(join(dir, PREVIOUS.record))) rmSync(join(dir, PREVIOUS.record));
  for (const file of binsOf(dir, LATEST.prefix)) {
    const name = file.slice(0, -".bin".length);
    const moved = `${PREVIOUS.prefix}${name.slice(LATEST.prefix.length)}`;
    renameSync(join(dir, file), join(dir, `${moved}.bin`));
    const entry = index[name];
    delete index[name];
    if (entry) index[moved] = entry;
  }
  if (existsSync(join(dir, LATEST.record))) renameSync(join(dir, LATEST.record), join(dir, PREVIOUS.record));
}

/** Drops each previous file that the latest set holds byte for byte (same account, length and SHA-256). */
export function shareIdentical(dir: string, index: Index): string[] {
  const shared: string[] = [];
  for (const name of Object.keys(index).filter((n) => n.startsWith(PREVIOUS.prefix))) {
    const latest = index[`${LATEST.prefix}${name.slice(PREVIOUS.prefix.length)}`];
    const entry = index[name]!;
    if (!latest || latest.sha256 !== entry.sha256 || latest.length !== entry.length) continue;
    rmSync(join(dir, `${name}.bin`));
    delete index[name];
    shared.push(name.slice(PREVIOUS.prefix.length));
  }
  return shared;
}
