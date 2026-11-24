/**
 * Purpose: what the Cake's duties remember across cycles (Sprint 47, lane qs), in memory like the Clock duties'
 *          budget (Sprint 46): per task (a Cake's moment, a pool's epoch, a resolution), its tries and when the next
 *          may run, a missed attempt retried after 1 minute doubling to 30 minutes, at most `TASK_BUDGET` tries
 *          [PROP]; the epochs in which each pool was seen updated, so a pool is read about once an epoch; and the alerts
 *          already said, once per key. A restart forgets it all and starts again from the chain, which loses nothing:
 *          every task is re-derived from the Cake each cycle, and the program refuses a record made twice.
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the Cake and kind 19)
 */
export const RETRY_FIRST_MS = 60_000;
export const RETRY_MAX_MS = 30 * 60_000;
/** Tries of one task before it is left to the alert and to anyone's record script [PROP; the Clock duties' 40]. */
export const TASK_BUDGET = 40;

type Tries = { count: number; nextAt: number };

export type CakeMemory = {
  /** Whether task `key` may run at `nowMs` (its budget not spent, its back-off over). */
  mayTry(key: string, nowMs: number): boolean;
  /** A try of `key` failed at `nowMs`: the next waits twice as long, up to 30 minutes. */
  failed(key: string, nowMs: number): void;
  /** `key` is done: forgotten. */
  done(key: string): void;
  /** Tries spent on `key`. */
  tries(key: string): number;
  /** Pool `pool` was seen updated in `epoch`. */
  poolUpdated(pool: string, epoch: bigint): void;
  poolUpdatedIn(pool: string, epoch: bigint): boolean;
  /** True the first time `key` is alerted, false after (the alerter's own window de-duplicates too). */
  firstAlert(key: string): boolean;
  /** The machine time of the last hourly scan, and its setter. */
  lastScanMs: number;
};

export function createCakeMemory(): CakeMemory {
  const tries = new Map<string, Tries>();
  const pools = new Map<string, bigint>();
  const alerted = new Set<string>();
  return {
    mayTry(key, nowMs) {
      const t = tries.get(key);
      return !t || (t.count < TASK_BUDGET && nowMs >= t.nextAt);
    },
    failed(key, nowMs) {
      const count = (tries.get(key)?.count ?? 0) + 1;
      const wait = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** (count - 1));
      tries.set(key, { count, nextAt: nowMs + wait });
    },
    done(key) {
      tries.delete(key);
    },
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
    lastScanMs: 0,
  };
}
