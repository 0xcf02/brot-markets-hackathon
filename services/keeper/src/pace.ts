/**
 * Purpose: how soon the keeper's next cycle must run (RPC round 3, 2026-11-23; the one devnet key on Helius's Free
 *          plan). Each cycle reads one `getMultipleAccounts` (5,760 a day at 15 s), and most cycles find nothing:
 *          a price campaign's account changes only when a price is written, about every 75 s. With KEEPER_PACE=on,
 *          after a cycle with nothing to do the keeper waits for the next price write (our pusher's loopback signal,
 *          POST /wake) or for the next time a rule turns on the clock, whichever is first, at most KEEPER_IDLE_MS,
 *          and never sooner than KEEPER_CYCLE_MS after the last cycle began (the old cadence stays the floor).
 *          It stays at KEEPER_CYCLE_MS, as before, while any of these holds (`hot`, the first one named):
 *          - this cycle tried a resolution, whatever its answer (a held refusal is not tried: refusal-hold.ts);
 *          - the settlement has pending work or sent anything; the stage-1 re-read is configured (RPC B); the pool
 *            task acted or failed;
 *          - an open campaign is not a price campaign: its account changes with no signal from our pusher;
 *          - an open campaign is past its deadline (a NO or a void to record), or any campaign is contested or
 *            settling.
 *          The clock's turns (`dueInSecs`, chain time): an open campaign's deadline + 60 s, when a NO can be recorded,
 *          and an in-review campaign's review end, when it can be finalized.
 *          Why a price write is never missed: our pusher writes every feed with an open campaign and signals each
 *          landed write, so the cycle reads the written account while it is current, as the 15 s cadence did; a
 *          signal within 15 s of the last cycle waits for the floor, as the old cadence would have. A write it did not
 *          signal (Pyth's own hourly SOL/USD push, a lost signal) is read at the next signal or within KEEPER_IDLE_MS.
 *          A new campaign moves the config's bytes, so the next cycle, at the latest at the next signal, lists it.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (RPC round 3, 2026-11-23)
 */
import { ReaderKind, Status } from "@brot/sdk/read";

import type { ChainView } from "./chain";
import type { CycleReport } from "./cycle";

/** A NO is recorded only this long after the deadline (the program's rule). */
export const NO_AFTER_DEADLINE_SECS = 60n;

export type Pace = {
  /** Why the next cycle runs at the old cadence; null when it may wait. */
  hot: string | null;
  /** Chain seconds until the next turn of a rule on the clock; null when none is ahead. */
  dueInSecs: number | null;
};

type Acts = Pick<CycleReport, "counts" | "settle" | "contest" | "pool">;

const tried = (r: Acts) => r.counts.resolved + r.counts.wouldResolve + r.counts.refused + r.counts.failed > 0;
const settling = (r: Acts) =>
  Object.values(r.settle.pending).some((n) => n > 0) ||
  r.settle.landed + r.settle.wouldSend + r.settle.refused + r.settle.failed > 0;
const pooled = (r: Acts) => r.pool !== null && ("error" in r.pool || r.pool.landed + r.pool.failed > 0);

export function paceOf(view: Pick<ChainView, "campaigns" | "chain">, report: Acts): Pace {
  const now = view.chain.unixTimestamp;
  const statuses = view.campaigns.map((c) => c.campaign);
  const open = statuses.filter((c) => c.status === Status.Open);
  const hot = tried(report)
    ? "attempt"
    : settling(report)
      ? "settlement"
      : report.contest !== null
        ? "contest"
        : pooled(report)
          ? "pool"
          : open.some((c) => c.kind !== ReaderKind.PriceTouch)
            ? "kind"
            : open.some((c) => now >= c.deadlineAt)
              ? "deadline"
              : statuses.some((c) => c.status === Status.Contested || c.status === Status.Settling)
                ? "status"
                : null;
  const turns = [
    ...open.map((c) => c.deadlineAt + NO_AFTER_DEADLINE_SECS),
    ...statuses.filter((c) => c.status === Status.InReview).map((c) => c.reviewEndsAt),
  ].filter((at) => at > now);
  const next = turns.length > 0 ? turns.reduce((a, b) => (b < a ? b : a)) : null;
  return { hot, dueInSecs: next === null ? null : Number(next - now) };
}

/**
 * The milliseconds to wait from the cycle's start: `cycleMs` while hot; otherwise until the next turn on the clock
 * (one second after it) or `idleMs`, whichever is sooner, never under `cycleMs`.
 */
export function waitMs(pace: Pace, cycleMs: number, idleMs: number): number {
  if (pace.hot !== null) return cycleMs;
  const due = pace.dueInSecs === null ? idleMs : (pace.dueInSecs + 1) * 1_000;
  return Math.max(cycleMs, Math.min(idleMs, due));
}

/** A wait that a poke ends early, never before its floor; pokes before a wait begins are kept for it. */
export function createPokeWait() {
  let pending = false;
  let onPoke: (() => void) | null = null;
  return {
    poke() {
      pending = true;
      onPoke?.();
    },
    /** Resolves after `maxMs`, or on a poke once `floorMs` has passed (a poke before the floor ends it at the floor). */
    wait(floorMs: number, maxMs: number): Promise<"timer" | "poke"> {
      return new Promise((resolve) => {
        let early: ReturnType<typeof setTimeout> | undefined;
        const started = Date.now();
        const finish = (why: "timer" | "poke") => {
          clearTimeout(timer);
          clearTimeout(early);
          onPoke = null;
          pending = false;
          resolve(why);
        };
        const timer = setTimeout(() => finish("timer"), Math.max(0, maxMs));
        onPoke = () => {
          const left = floorMs - (Date.now() - started);
          if (left <= 0) finish("poke");
          else early ??= setTimeout(() => finish("poke"), left);
        };
        if (pending) onPoke();
      });
    },
  };
}
