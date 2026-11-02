/**
 * Purpose: what the house opener persists before it sends (Sprint 31; Sprint 25's DoD: "persists the id before sending,
 *          simulates, then sends"): for each schedule item and period, the campaign id drawn for it, its deadline, where
 *          the opening stands (`pending` once the id is written and until the chain shows the campaign, `landed` then,
 *          `refused` when the program refused it) and its last signature. Written whole to a new file then renamed over
 *          the old one, so a crash never leaves half a file; a file that does not parse stops the house opener rather
 *          than draw new ids over the ones it holds, since a retry with the same id is what makes a second send harmless
 *          (the program refuses a campaign id twice, and a question twice). It holds no key and no money; every opening
 *          it made is on-chain, so it is not a K-05 exception. The newest 500 records are kept. Since the fix round each
 *          save is flushed to the disk (fsync of the file, then of its directory) before it returns, so the id is
 *          durable before the send, not only written. Since Sprint 36 (lane s36f1) a transient refusal keeps the record
 *          `pending` with the time of its next try and the refusal's code (house-retry.ts).
 * Version: 0.0.3 (Sprint 36: `retry_at`, `last_code`; 0.0.2, the fix round: fsync)
 * Sprint:  31 (keeper v5, the house opener); 36
 */
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export type HouseRecord = {
  name: string;
  period: number;
  id: string;
  deadline_at: string;
  status: "pending" | "landed" | "refused";
  signature: string | null;
  tries: number;
  updated_at: number;
  /** A transient refusal's next try, by the wall clock (ms); absent or null: try at the next cycle (Sprint 36). */
  retry_at?: number | null;
  /** The program's error code of the last refusal, kept for the operator. */
  last_code?: number | null;
};

export type HouseState = { version: 1; openings: HouseRecord[] };

const KEEP = 500;

/** The state file is not one this module wrote. */
export class StateRefused extends Error {
  override name = "StateRefused";
}

export function loadState(path: string): HouseState {
  if (!existsSync(path)) return { version: 1, openings: [] };
  let state: HouseState;
  try {
    state = JSON.parse(readFileSync(path, "utf8")) as HouseState;
  } catch {
    throw new StateRefused("the house state file does not parse: fix or move it before the house opener runs again");
  }
  if (state?.version !== 1 || !Array.isArray(state.openings))
    throw new StateRefused("not a house state file (version 1)");
  return state;
}

/** Writes `text` to `path` and flushes it to the disk before returning. */
function writeDurably(path: string, text: string): void {
  const fd = openSync(path, "w", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** The state on the disk, flushed (the file, then its directory's rename) before the caller sends anything. */
export function saveState(path: string, state: HouseState): void {
  const kept = { version: 1 as const, openings: state.openings.slice(-KEEP) };
  writeDurably(`${path}.tmp`, `${JSON.stringify(kept, null, 1)}\n`);
  renameSync(`${path}.tmp`, path);
  const dir = openSync(dirname(path), "r");
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

/** The record of an item's period, if any. */
export const recordOf = (state: HouseState, name: string, period: number) =>
  state.openings.find((r) => r.name === name && r.period === period) ?? null;

/** A random campaign id (u64), drawn once per item and period. */
export function drawId(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return new DataView(bytes.buffer).getBigUint64(0, true);
}
