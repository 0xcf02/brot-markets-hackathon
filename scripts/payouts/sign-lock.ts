/**
 * Purpose: the signer's run lock (Sprint 31's fix rounds, the red team's replay findings): one file per batch, named
 *          after the SHA-256 of its cluster, payer, program and batch (the third round: not the plan file's hash, so a
 *          re-prepared file of the same batch finds the same lock), in a fixed directory of the signing machine
 *          (`~/.brot-payouts/locks` [PROP], mode 0700, never a symbolic link), created exclusively (`wx`, mode 0600,
 *          flushed to the disk) after the typed confirmation and before the checks that are run again and the first send,
 *          and never removed. A second run of the same batch, at once after an interruption or in another terminal,
 *          finds it and refuses, naming when the first one started: the chain may not show the first run's sends yet, so
 *          only a new batch, prepared after `record`, may pay what is missing. Holds no key.
 * Version: 0.2.0 (the third fix round: keyed by the batch)
 * Sprint:  31 (the payout pipeline)
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { PlanRefused } from "../../services/ledger/src/payouts/plan-check";

/** The signing machine's lock directory, a working value [PROP] Ronaldo confirms at G-people. */
export const LOCK_DIR = join(homedir(), ".brot-payouts", "locks");

/** The lock's key: one batch of one program, paid by one payer, on one cluster, whatever file carries it. */
export const batchKey = (p: { genesis: string; payer: string; program: string; batch: number }) =>
  createHash("sha256").update(`brot-payout-lock/1\n${p.genesis}\n${p.payer}\n${p.program}\n${p.batch}`).digest("hex");

const pathOf = (dir: string, key: string) => join(dir, `${key}.lock`);
const started = (path: string) => {
  try {
    return (JSON.parse(fs.readFileSync(path, "utf8")) as { started_at?: string }).started_at ?? "an unknown time";
  } catch {
    return "an unknown time";
  }
};
const refusal = (path: string) =>
  new PlanRefused(
    `this batch was already started on this machine at ${started(path)} (${path}): never sign it again; on the ` +
      `server run record, then record --cancel, and prepare a new batch for what did not land: nothing sent`,
  );

/** The directory, made with mode 0700 when missing; refused when it is a link or not a directory. */
function lockDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const at = fs.lstatSync(dir);
  if (at.isSymbolicLink() || !at.isDirectory()) throw new PlanRefused(`${dir} is not a directory: nothing sent`);
  fs.chmodSync(dir, 0o700);
  return dir;
}

/** Refuses at once when this batch was already started here. */
export function checkUnlocked(dir: string, key: string): void {
  const path = pathOf(lockDir(dir), key);
  if (fs.existsSync(path)) throw refusal(path);
}

/** Creates the batch's lock, exclusively; refuses when another run made it first. */
export function takeLock(dir: string, key: string, info: { program: string; batch: number }): string {
  const path = pathOf(lockDir(dir), key);
  let fd: number;
  try {
    fd = fs.openSync(path, "wx", 0o600);
  } catch (caught) {
    if ((caught as { code?: string }).code === "EEXIST") throw refusal(path);
    throw caught;
  }
  try {
    fs.writeSync(fd, `${JSON.stringify({ ...info, started_at: new Date().toISOString(), pid: process.pid })}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return path;
}
