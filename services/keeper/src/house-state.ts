/**
 * Purpose: what the house opener persists before it sends (Sprint 31; Sprint 25's DoD: "persists the id before sending,
 *          simulates, then sends"): for each schedule item and period, the campaign id drawn for it, its deadline, where
 *          the opening stands (`pending` once the id is written and until the chain shows the campaign, `landed` then,
 *          `refused` when the program refused it) and its last signature. Written whole to a new file then renamed over
 *          the old one, so a crash never leaves half a file; a file that does not parse stops the house opener rather
 *          than draw new ids over the ones it holds, since a retry with the same id is what makes a second send harmless
 *          (the program refuses a campaign id twice, and a question twice). It holds no key and no money; every opening
 *          it made is on-chain, so it is not a K-05 exception. The newest 500 records are kept.
 * Version: 0.0.1
 * Sprint:  31 (keeper v5, the house opener)
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export type HouseRecord = {
  name: string;
  period: number;
  id: string;
  deadline_at: string;
  status: "pending" | "landed" | "refused";
  signature: string | null;
  tries: number;
  updated_at: number;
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

export function saveState(path: string, state: HouseState): void {
  const kept = { version: 1 as const, openings: state.openings.slice(-KEEP) };
  writeFileSync(`${path}.tmp`, `${JSON.stringify(kept, null, 1)}\n`, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

/** The record of an item's period, if any. */
export const recordOf = (state: HouseState, name: string, period: number) =>
  state.openings.find((r) => r.name === name && r.period === period) ?? null;

/** A random campaign id (u64), drawn once per item and period. */
export function drawId(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return new DataView(bytes.buffer).getBigUint64(0, true);
}
