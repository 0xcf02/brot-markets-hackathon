/**
 * Purpose: the ledger service's nightly backup (V5-PROGRAM-SPEC 1.0 §9.1, "with nightly backups"; A-4; Sprint 31): every
 *          domain file of the data directory (DOMAIN_FILES, each opened as its own domain, so a foreign or damaged file
 *          is named and not copied) copied whole by SQLite's `VACUUM INTO`, consistent at one moment beside the running
 *          service (WAL), into a new folder of the backup directory named for the UTC day, each under a temporary name,
 *          opened as its domain, checked by `PRAGMA integrity_check`, then renamed (mode 0600). Each record log
 *          (records.ts) is verified whole first, every place, link, time, hash and signature (the second fix round), and
 *          the previous good backup's heads must still hold in it (its heads file gone is alerted, never thrown); each log's head is published in the day's
 *          `record-heads.json` and, one JSON line per log, on the system journal, which the ledger's user cannot rewrite
 *          (its copy off the server is G-server's step). The backup is marked good (`backup-ok.json`) only when no file
 *          was refused, no head broken and every log verified; otherwise a broken log is alerted and the run fails. Only
 *          after a good backup are the day folders older than the last `BACKUP_KEEP_DAYS` (14, today's included) removed:
 *          the backups only, never a ledger row, which is never deleted. The server's own 30-day backups apply on top.
 *          Run by `brot-ledger-backup.service` from its timer (deploy/vps/); the copy off the server (VM 2) is not built.
 * Version: 0.2.1 (the third fix round: a missing heads file alerted; 0.2.0: the logs verified, the heads on the
 *          journal, the good mark)
 * Sprint:  31 (the ledger service)
 *
 * Run (as the ledger's user): LEDGER_DATA_DIR=... LEDGER_BACKUP_DIR=... bun services/ledger/src/backup.ts
 */
import * as fs from "node:fs";
import { join } from "node:path";

import { createAlerter } from "../../keeper/src/alert";
import { BACKUP_KEEP_DAYS } from "./config";
import { DOMAIN_FILES } from "./domains";
import { chainHead, checkHead, verifyChain, type ChainHead } from "./records";
import { openDomain, snapshotDomain, type DomainSpec } from "./store";

export type BackupReport = {
  day: string;
  copied: string[];
  kept: string[];
  refused: { file: string; error: string }[];
  heads: Record<string, ChainHead | null>;
  headsBroken: string[];
  /** The last good backup's day when its heads file is gone or unreadable. */
  headsMissing: string | null;
  chainsBroken: { domain: string; seq: number }[];
  good: boolean;
  removed: string[];
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const HEADS_FILE = "record-heads.json";
export const GOOD_FILE = "backup-ok.json";
const hasRecords = (spec: DomainSpec) => spec.schema.some((sql) => sql.includes("CREATE TABLE records"));
const writeFresh = (path: string, text: string) => {
  fs.rmSync(path, { force: true });
  fs.writeFileSync(path, text, { mode: 0o600, flag: "wx" });
  fs.chmodSync(path, 0o600);
};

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

/**
 * The heads the most recent earlier good backup published, or none; `missing` names that day when its heads file is
 * gone or unreadable (the third round: an alert, never a throw before one).
 */
function previousHeads(backupDir: string, day: string) {
  const days = fs
    .readdirSync(backupDir)
    .filter((n) => DAY.test(n) && n < day && fs.existsSync(join(backupDir, n, GOOD_FILE)));
  const last = days.sort().at(-1);
  if (last === undefined) return { heads: {} as Record<string, ChainHead | null>, missing: null };
  try {
    const heads = (JSON.parse(fs.readFileSync(join(backupDir, last, HEADS_FILE), "utf8")) as { heads?: unknown }).heads;
    if (heads === null || typeof heads !== "object") throw new Error("no heads");
    return { heads: heads as Record<string, ChainHead | null>, missing: null };
  } catch {
    return { heads: {} as Record<string, ChainHead | null>, missing: last };
  }
}

export async function backupAll(
  dataDir: string,
  backupDir: string,
  now: Date,
  o: { keepDays?: number; journal?: (line: string) => void } = {},
): Promise<BackupReport> {
  const day = now.toISOString().slice(0, 10);
  const target = join(backupDir, day);
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  const report: BackupReport = {
    ...{ day, copied: [], kept: [], refused: [], heads: {}, headsBroken: [], headsMissing: null, chainsBroken: [] },
    ...{ good: false, removed: [] },
  };
  const previous = previousHeads(backupDir, day);
  const before = previous.heads;
  report.headsMissing = previous.missing;
  for (const { file, spec } of DOMAIN_FILES) {
    const source = join(dataDir, file);
    if (!fs.existsSync(source)) continue;
    try {
      if (hasRecords(spec)) {
        const live = openDomain(source, spec, { readonly: true });
        try {
          const broken = await verifyChain(live, spec.name);
          if (broken !== null) report.chainsBroken.push({ domain: spec.name, seq: broken });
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
  writeFresh(join(target, HEADS_FILE), `${JSON.stringify({ day, heads: report.heads }, null, 2)}\n`);
  const journal = o.journal ?? ((line: string) => console.log(line));
  for (const [domain, head] of Object.entries(report.heads))
    journal(
      JSON.stringify({ event: "ledger-record-head", day, domain, seq: head?.seq ?? 0, hash: head?.hash ?? null }),
    );
  report.good =
    report.refused.length === 0 &&
    report.headsBroken.length === 0 &&
    report.headsMissing === null &&
    report.chainsBroken.length === 0;
  fs.rmSync(join(target, GOOD_FILE), { force: true });
  if (!report.good) return report;
  writeFresh(join(target, GOOD_FILE), `${JSON.stringify({ day, files: [...report.copied, ...report.kept].sort() })}\n`);
  const oldest = new Date(now.getTime() - ((o.keepDays ?? BACKUP_KEEP_DAYS) - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10);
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
  const report = await backupAll(dataDir, backupDir, new Date());
  const alerter = createAlerter();
  for (const b of report.chainsBroken) alerter.alert("ledger_records_broken", b.domain, { seq: b.seq, check: "chain" });
  for (const d of report.headsBroken) alerter.alert("ledger_records_broken", d, { check: "published head" });
  if (report.headsMissing !== null)
    alerter.alert("ledger_records_broken", "record-heads", { check: "heads file", day: report.headsMissing });
  console.log(JSON.stringify({ event: "ledger-backup", keepDays: BACKUP_KEEP_DAYS, ...report }));
  if (!report.good) process.exit(1);
}
