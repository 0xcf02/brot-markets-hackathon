/**
 * Purpose: the ledger service's nightly backup (V5-PROGRAM-SPEC 1.0 §9.1, "with nightly backups"; A-4; Sprint 31): every
 *          domain file of the data directory (DOMAIN_FILES, each opened as its own domain, so a foreign or damaged file
 *          is named and not copied) copied whole by SQLite's `VACUUM INTO`, consistent at one moment beside the running
 *          service (WAL), into a new folder of the backup directory named for the UTC day. Since the fix round each copy
 *          is written under a temporary name, opened as its domain and checked by `PRAGMA integrity_check`, and only
 *          then renamed to its name (mode 0600), so a day's folder never holds a half-written or damaged copy; and the
 *          head of each record log (records.ts: its last `seq` and hash) is published with the backup, in the day's
 *          `record-heads.json` and on the JSON line, after checking that the previous backup's heads still hold in the
 *          live file: a log re-hashed whole is named and the run fails. A file already backed up that day is left as it
 *          is (a second run is harmless). Then only the last `BACKUP_KEEP_DAYS` day folders (14, today's included; config.ts) are kept:
 *          the backups only, never a ledger row, which is never deleted. The server's own 30-day backups apply on top.
 *          Run by `brot-ledger-backup.service` from its timer (deploy/vps/); the copy off the server (VM 2) is not
 *          built, as for the indexer's snapshot.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the ledger service)
 *
 * Run (as the ledger's user): LEDGER_DATA_DIR=... LEDGER_BACKUP_DIR=... bun services/ledger/src/backup.ts
 */
import * as fs from "node:fs";
import { join } from "node:path";

import { BACKUP_KEEP_DAYS } from "./config";
import { DOMAIN_FILES } from "./domains";
import { chainHead, checkHead, type ChainHead } from "./records";
import { openDomain, snapshotDomain, type DomainSpec } from "./store";

export type BackupReport = {
  day: string;
  copied: string[];
  kept: string[];
  refused: { file: string; error: string }[];
  heads: Record<string, ChainHead | null>;
  headsBroken: string[];
  removed: string[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const HEADS_FILE = "record-heads.json";
const hasRecords = (spec: DomainSpec) => spec.schema.some((sql) => sql.includes("CREATE TABLE records"));

/** Copies `source` to `final` through a temporary file checked whole; throws (and leaves nothing) on any failure. */
function checkedCopy(source: string, final: string, spec: DomainSpec): void {
  const temp = `${final}.partial`;
  fs.rmSync(temp, { force: true });
  try {
    snapshotDomain(source, temp, spec);
    fs.chmodSync(temp, 0o600);
    const copy = openDomain(temp, spec, { readonly: true });
    try {
      const rows = copy.db.query("PRAGMA integrity_check").all() as { integrity_check: string }[];
      if (rows.length !== 1 || rows[0]!.integrity_check !== "ok") throw new Error("IntegrityCheckFailed");
    } finally {
      copy.close();
    }
    fs.renameSync(temp, final);
  } catch (caught) {
    fs.rmSync(temp, { force: true });
    throw caught;
  }
}

/** The heads the most recent earlier backup published, or none. */
function previousHeads(backupDir: string, day: string): Record<string, ChainHead | null> {
  const days = fs
    .readdirSync(backupDir)
    .filter((n) => DAY.test(n) && n < day && fs.existsSync(join(backupDir, n, HEADS_FILE)));
  const last = days.sort().at(-1);
  return last ? (JSON.parse(fs.readFileSync(join(backupDir, last, HEADS_FILE), "utf8")).heads ?? {}) : {};
}

export function backupAll(dataDir: string, backupDir: string, now: Date, keepDays = BACKUP_KEEP_DAYS): BackupReport {
  const day = now.toISOString().slice(0, 10);
  const target = join(backupDir, day);
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  const report: BackupReport = { day, copied: [], kept: [], refused: [], heads: {}, headsBroken: [], removed: [] };
  const before = previousHeads(backupDir, day);
  for (const { file, spec } of DOMAIN_FILES) {
    const source = join(dataDir, file);
    if (!fs.existsSync(source)) continue;
    try {
      if (hasRecords(spec)) {
        const live = openDomain(source, spec, { readonly: true });
        try {
          const old = before[spec.name];
          if (old && !checkHead(live, old)) report.headsBroken.push(spec.name);
          report.heads[spec.name] = chainHead(live);
        } finally {
          live.close();
        }
      }
      if (fs.existsSync(join(target, file))) report.kept.push(file);
      else (checkedCopy(source, join(target, file), spec), report.copied.push(file));
    } catch (caught) {
      report.refused.push({ file, error: caught instanceof Error ? caught.name : "Error" });
    }
  }
  const heads = join(target, HEADS_FILE);
  fs.rmSync(heads, { force: true });
  Bun.write(heads, `${JSON.stringify({ day, heads: report.heads }, null, 2)}\n`);
  fs.chmodSync(heads, 0o600);
  const oldest = new Date(now.getTime() - (keepDays - 1) * 86_400_000).toISOString().slice(0, 10);
  for (const name of fs.readdirSync(backupDir)) {
    if (!DAY.test(name) || name >= oldest || !fs.statSync(join(backupDir, name)).isDirectory()) continue;
    fs.rmSync(join(backupDir, name), { recursive: true, force: true });
    report.removed.push(name);
  }
  return report;
}

if (import.meta.main) {
  const [dataDir, backupDir] = [process.env.LEDGER_DATA_DIR?.trim(), process.env.LEDGER_BACKUP_DIR?.trim()];
  if (!dataDir || !backupDir) throw new Error("set LEDGER_DATA_DIR and LEDGER_BACKUP_DIR");
  const report = backupAll(dataDir, backupDir, new Date());
  console.log(JSON.stringify({ event: "ledger-backup", keepDays: BACKUP_KEEP_DAYS, ...report }));
  if (report.refused.length > 0 || report.headsBroken.length > 0) process.exit(1);
}
