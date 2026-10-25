/**
 * Purpose: the ledger service's nightly backup (V5-PROGRAM-SPEC 1.0 §9.1, "with nightly backups"; A-4; Sprint 31): every
 *          domain file of the data directory (DOMAIN_FILES, each opened as its own domain, so a foreign or damaged file
 *          is named and not copied) copied whole by SQLite's `VACUUM INTO`, consistent at one moment beside the running
 *          service (WAL), into a new folder of the backup directory named for the UTC day; a file already backed up that
 *          day is left as it is (a second run is harmless). Then the day folders older than `keepDays` are removed.
 *          Prints one JSON line. Run by the unit `brot-ledger-backup.service` from its timer (deploy/vps/); the copy off
 *          the server (VM 2) is not built, as for the indexer's snapshot.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 *
 * Run (as the ledger's user): LEDGER_DATA_DIR=... LEDGER_BACKUP_DIR=... bun services/ledger/src/backup.ts
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

import { DOMAIN_FILES } from "./domains";
import { snapshotDomain } from "./store";

export type BackupReport = {
  day: string;
  copied: string[];
  kept: string[];
  refused: { file: string; error: string }[];
  removed: string[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function backupAll(dataDir: string, backupDir: string, now: Date, keepDays: number): BackupReport {
  const day = now.toISOString().slice(0, 10);
  const target = join(backupDir, day);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  const report: BackupReport = { day, copied: [], kept: [], refused: [], removed: [] };
  for (const { file, spec } of DOMAIN_FILES) {
    const source = join(dataDir, file);
    if (!existsSync(source)) continue;
    if (existsSync(join(target, file))) {
      report.kept.push(file);
      continue;
    }
    try {
      snapshotDomain(source, join(target, file), spec);
      report.copied.push(file);
    } catch (caught) {
      report.refused.push({ file, error: caught instanceof Error ? caught.name : "Error" });
    }
  }
  const oldest = new Date(now.getTime() - keepDays * 86_400_000).toISOString().slice(0, 10);
  for (const name of readdirSync(backupDir)) {
    if (!DAY.test(name) || name >= oldest || !statSync(join(backupDir, name)).isDirectory()) continue;
    rmSync(join(backupDir, name), { recursive: true, force: true });
    report.removed.push(name);
  }
  return report;
}

if (import.meta.main) {
  const [dataDir, backupDir] = [process.env.LEDGER_DATA_DIR?.trim(), process.env.LEDGER_BACKUP_DIR?.trim()];
  if (!dataDir || !backupDir) throw new Error("set LEDGER_DATA_DIR and LEDGER_BACKUP_DIR");
  const keep = Number(process.env.LEDGER_BACKUP_KEEP_DAYS?.trim() || "14");
  if (!Number.isInteger(keep) || keep < 1)
    throw new Error("LEDGER_BACKUP_KEEP_DAYS must be a whole number of at least 1");
  const report = backupAll(dataDir, backupDir, new Date(), keep);
  console.log(JSON.stringify({ event: "ledger-backup", ...report }));
  if (report.refused.length > 0) process.exit(1);
}
