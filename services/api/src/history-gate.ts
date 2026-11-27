/**
 * Purpose: when the read API's history reads the chain (the RPC credit cut of 2026-11-18). Each history refresh spends
 *          a `getSignaturesForAddress` credit, so it runs only while it may find something: until its first refresh
 *          and while it is incomplete (a failed listing, transactions still queued); for HOLD_MS after the snapshot's
 *          mark moved (snapshot-carry.ts: the config's bytes, a campaign that appeared or left, a campaign's `eventSeq`;
 *          every event the leaderboard keeps moves one), long enough for the transaction the snapshot saw at
 *          `confirmed` to reach `finalized`, where the history lists; and every EVERY_MS whatever the mark says, so a
 *          transaction that moves neither (a voucher load, a referral link, a credit grant) is listed within five
 *          minutes. `createTicks` lets the history loop wait for the next snapshot, so a hold starts at the snapshot
 *          that saw the change, and a refresh the hold allows is the first one after the transaction is finalized.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18 (the audit's F2)
 */
import type { History } from "./history";

export const HOLD_MS = 60_000;
export const EVERY_MS = 300_000;

export type HistoryGate = {
  /** Whether the history should refresh now; reads the mark, so call it once per turn of the loop. */
  due(history: Pick<History, "ready" | "complete">): boolean;
  /** A refresh was made (whatever it found). */
  ran(): void;
};

export function createHistoryGate(o: {
  mark: () => string | null;
  now?: () => number;
  holdMs?: number;
  everyMs?: number;
}): HistoryGate {
  const now = o.now ?? Date.now;
  const [holdMs, everyMs] = [o.holdMs ?? HOLD_MS, o.everyMs ?? EVERY_MS];
  let seen: string | null | undefined;
  let changedAt = Number.NEGATIVE_INFINITY;
  let ranAt = Number.NEGATIVE_INFINITY;
  return {
    due(history) {
      const t = now();
      const mark = o.mark();
      if (seen !== undefined && mark !== seen) changedAt = t;
      seen = mark;
      const held = t < changedAt || t - changedAt < holdMs;
      return !history.ready() || !history.complete() || held || t < ranAt || t - ranAt >= everyMs;
    },
    ran() {
      ranAt = now();
    },
  };
}

/** The snapshot loop's beat: `fire` after each snapshot; `next` waits for the next one, or `maxMs` if none comes. */
export function createTicks() {
  let waiting: (() => void)[] = [];
  return {
    fire() {
      const woken = waiting;
      waiting = [];
      for (const wake of woken) wake();
    },
    next(maxMs: number): Promise<void> {
      return new Promise((done) => {
        const wake = () => {
          clearTimeout(timer);
          waiting = waiting.filter((w) => w !== wake);
          done();
        };
        const timer = setTimeout(wake, maxMs);
        waiting.push(wake);
      });
    },
  };
}
