/**
 * Purpose: the signer's run lock (Sprint 31's second fix round, the red team's high finding): one file per plan, named
 *          after the plan's SHA-256, in a fixed directory of the signing machine (`~/.brot-payouts/locks`, mode 0700,
 *          never a symbolic link), created exclusively (`wx`, mode 0600, flushed to the disk) before the first send and
 *          never removed. A second run of the same plan, at once after an interruption or in another terminal, finds it
 *          and refuses, naming when the first one started: the chain may not show the first run's sends yet, so only a
 *          new batch, prepared after `record`, may pay what is missing. Holds no key.
 * Version: 0.1.0 (the second fix round)
 * Sprint:  31 (the payout pipeline)
 */
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { PlanRefused } from "../../services/ledger/src/payouts/plan-check";

/** The signing machine's lock directory. */
export const LOCK_DIR = join(homedir(), ".brot-payouts", "locks");

const pathOf = (dir: string, sha256: string) => join(dir, `${sha256}.lock`);
const started = (path: string) => {
  try {
    return (JSON.parse(readFileSync(path, "utf8")) as { started_at?: string }).started_at ?? "an unknown time";
  } catch {
    return "an unknown time";
  }
};
const refusal = (path: string) =>
  new PlanRefused(
    `this plan was already started on this machine at ${started(path)} (${path}): never sign it again; on the ` +
      `server run record, then record --cancel, and prepare a new batch for what did not land: nothing sent`,
  );

/** The directory, made with mode 0700 when missing; refused when it is a link or anyone else may enter it. */
function lockDir(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = lstatSync(dir);
  if (at.isSymbolicLink() || !at.isDirectory()) throw new PlanRefused(`${dir} is not a directory: nothing sent`);
  chmodSync(dir, 0o700);
  return dir;
}

/** Refuses at once when this plan was already started here. */
export function checkUnlocked(dir: string, sha256: string): void {
  const path = pathOf(lockDir(dir), sha256);
  if (existsSync(path)) throw refusal(path);
}

/** Creates the plan's lock, exclusively; refuses when another run made it first. */
export function takeLock(dir: string, sha256: string, info: { program: string; batch: number }): string {
  const path = pathOf(lockDir(dir), sha256);
  let fd: number;
  try {
    fd = openSync(path, "wx", 0o600);
  } catch (caught) {
    if ((caught as { code?: string }).code === "EEXIST") throw refusal(path);
    throw caught;
  }
  try {
    writeSync(fd, `${JSON.stringify({ ...info, started_at: new Date().toISOString(), pid: process.pid })}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return path;
}
