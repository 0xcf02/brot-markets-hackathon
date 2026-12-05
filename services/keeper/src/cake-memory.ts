/**
 * Purpose: what the Cake's duties remember across cycles (Sprint 47, lane qs), in memory like the Clock duties'
 *          budget (Sprint 46): per task (a Cake, a moment's record, a pool's epoch, a resolution), its tries and when
 *          the next may run: 1 minute doubling to 30, so `TASK_BUDGET` tries span a 24-hour price grace; past the budget
 *          a task is still tried every 6 hours (the fix round, coordinator M3 and L5) [ORCH 2026-11-24]. Also: the
 *          epochs in which each pool was seen updated; each moment's update fetched from Pyth's service and each proof
 *          posted, so a retry never asks the service again (its history is unmeasured, section 19); the alerts said,
 *          once per key; and the hourly scan's clock and back-off. A restart forgets it all and starts again from the
 *          chain, which loses nothing: every task is re-derived from the Cake, and the program refuses a record twice.
 * Version: 0.2.0 (the fix round: tries that span the grace, the long retry, the moment's update and proofs, the scan's
 *          back-off; 0.1.0, the first pass)
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
import type { Address } from "@solana/kit";

import type { AccumulatorUpdate } from "./pyth-hermes";
import { RaceCap } from "./race-cap";
import type { RaceScans } from "./race-state";

export const RETRY_FIRST_MS = 60_000;
export const RETRY_MAX_MS = 30 * 60_000;
/** Tries before a task is said spent (alerted once): about 26 hours at the 30-minute cap [ORCH 2026-11-24]. */
export const TASK_BUDGET = 60;
/** A spent task is still tried this often. */
export const LONG_RETRY_MS = 6 * 3_600_000;
/** The hourly scan, and its back-off after a failure: doubling to a day. */
export const SCAN_EVERY_MS = 3_600_000;
const SCAN_MAX_MS = 24 * 3_600_000;

type Tries = { count: number; nextAt: number };

export type CakeMemory = {
  /** Whether task `key` may run at `nowMs` (its back-off over). */
  mayTry(key: string, nowMs: number): boolean;
  /** A try of `key` failed (or only simulated) at `nowMs`: its back-off grows; true when the budget is now spent. */
  failed(key: string, nowMs: number): boolean;
  /** `key` is done: forgotten. */
  done(key: string): void;
  /** Sprint 53: when `key`'s back-off ends (this machine's ms), or null when it has none (the pace reads it: pot-waiting.ts). */
  retryAt(key: string): number | null;
  tries(key: string): number;
  poolUpdated(pool: string, epoch: bigint): void;
  poolUpdatedIn(pool: string, epoch: bigint): boolean;
  /** True the first time `key` is alerted, false after (the alerter's own window de-duplicates too). */
  firstAlert(key: string): boolean;
  /** A moment's update (`at`), kept while any of its records is open. */
  updates: Map<string, AccumulatorUpdate>;
  /** The account posted for a `feed:at` proof. */
  proofs: Map<string, Address>;
  /** Sprint 51: each race's scan, by the Cake's address: frontier, holes, what is stuck or pending (race-state.ts). */
  race: RaceScans;
  /** Sprint 51: called after a run that changed a race's frontier or holes; writes them where `KEEPER_RACE_STATE` says. */
  persistRace: (() => void) | null;
  /** Sprint 52: the races' request cap and 429 pause on Pyth's service (race-cap.ts); unlimited unless the setup gives one. */
  raceCap: RaceCap;
  /** Sprint 52: cycles in a row the cluster's Clock was seen behind this machine's while a race's book was open (clock-skew.ts). */
  skewRuns: number;
  /** Whether the hourly scan may run at `nowMs`; `scanned` sets the next, later after a failure. */
  mayScan(nowMs: number): boolean;
  scanned(nowMs: number, ok: boolean): void;
  /** Whether a scan has run since the start. */
  scannedOnce: boolean;
};

/** `race`: the scans a state file held (race-state.ts), so a restart goes on from them. */
export function createCakeMemory(race?: RaceScans, raceCap = new RaceCap(Infinity)): CakeMemory {
  const tries = new Map<string, Tries>();
  const pools = new Map<string, bigint>();
  const alerted = new Set<string>();
  let scanAt = 0;
  let scanFailures = 0;
  const memory: CakeMemory = {
    mayTry: (key, nowMs) => nowMs >= (tries.get(key)?.nextAt ?? 0),
    failed(key, nowMs) {
      const count = (tries.get(key)?.count ?? 0) + 1;
      const wait = count >= TASK_BUDGET ? LONG_RETRY_MS : Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** (count - 1));
      tries.set(key, { count, nextAt: nowMs + wait });
      return count === TASK_BUDGET;
    },
    done: (key) => void tries.delete(key),
    retryAt: (key) => tries.get(key)?.nextAt ?? null,
    tries: (key) => tries.get(key)?.count ?? 0,
    poolUpdated(pool, epoch) {
      if ((pools.get(pool) ?? -1n) < epoch) pools.set(pool, epoch);
    },
    poolUpdatedIn: (pool, epoch) => pools.get(pool) === epoch,
    firstAlert(key) {
      if (alerted.has(key)) return false;
      alerted.add(key);
      return true;
    },
    updates: new Map(),
    proofs: new Map(),
    race: race ?? new Map(),
    persistRace: null,
    raceCap,
    skewRuns: 0,
    mayScan: (nowMs) => nowMs >= scanAt,
    scanned(nowMs, ok) {
      scanFailures = ok ? 0 : scanFailures + 1;
      scanAt = nowMs + (ok ? SCAN_EVERY_MS : Math.min(SCAN_MAX_MS, SCAN_EVERY_MS * 2 ** scanFailures));
      memory.scannedOnce = true;
    },
    scannedOnce: false,
  };
  return memory;
}
