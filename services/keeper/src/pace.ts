/**
 * Purpose: how soon the keeper's next cycle must run (RPC round 3, 2026-11-23; the one devnet key on Helius's Free
 *          plan). Each cycle reads one `getMultipleAccounts` (5,760 a day at 15 s), and most cycles find nothing:
 *          a price campaign's account changes only when a price is written, about every 75 s. With KEEPER_PACE=on,
 *          after a cycle with nothing to do the keeper waits for the next price write (our pusher's loopback signal,
 *          POST /wake, which carries the slot the write landed in: wake-slot.ts) or for the next time a rule turns on
 *          the clock, whichever is first, at most KEEPER_IDLE_MS (40 s), and never sooner than KEEPER_CYCLE_MS after
 *          the last cycle began (the old cadence stays the floor).
 *          It stays at KEEPER_CYCLE_MS, as before, while any of these holds (`hot`, the first one named):
 *          - the head batch was read below the slot signalled (the node was behind it: wake-slot.ts);
 *          - this cycle tried a resolution, whatever its answer (a held refusal is not tried: refusal-hold.ts);
 *          - the settlement has pending work or sent anything; the stage-1 re-read is configured (RPC B); the pool
 *            task acted or failed;
 *          - an open campaign is not a price campaign: its account changes with no signal from our pusher;
 *          - the keeper knows a pot with a step due or near, or its last run was sending (the fix round: pot-pace.ts; a known pot no
 *            longer keeps the cadence for its whole life, red team H2): its duties follow no such signal;
 *          - an open campaign is past its deadline (a NO or a void to record), or any campaign is contested or
 *            settling.
 *          The clock's turns (`dueInSecs`, chain time): an open campaign's deadline + 60 s, when a NO can be recorded,
 *          and an in-review campaign's review end, when it can be finalized; a pot's own turns (pot-pace.ts) join them.
 *          A signalled write is read at its slot or later while it is current, as the 15 s cadence did; a signal within
 *          15 s of the last cycle waits for the floor, as the old cadence would have. A write the pusher does not
 *          signal (Pyth's own hourly SOL/USD push, another wallet using the permissionless push oracle, a feed outside
 *          the pusher's set, a push that landed after the pusher gave up on it) is read within 40 s, at most about
 *          45 s old: inside the 60 s a proof lives. The residual risk is in services/keeper/README.md ("The pace").
 *          A new campaign moves the config's bytes, so the next cycle, at the latest at the next signal, lists it.
 *          Sprint 53: the cycle gives it the Cake runner's last report and the runner's word on the pots that are waiting (pot-waiting.ts), so a pot
 *          at its daily bound or in its back-off is quiet until its own turn and an open race, F9, pool, curve or counter is not hot for its life.
 *          The fix round: `calm` (the day's call budget spent) turns an open pot's hot into a polled one (pot-pace.ts).
 * Version: 0.5.1 (the fix round: `calm`; 0.5.0, Sprint 53: the report and the waiting pots; 0.4.0, Sprint 52's fix round: a pot is hot only while a step is due or near; 0.3.0, the merge: a known pot keeps the cadence; 0.2.0, the review: the signalled slot, the 40 s cap;
 *          0.1.0)
 * Sprint:  outside the roadmap (RPC round 3, 2026-11-23)
 */
import { ReaderKind, Status } from "@brot/sdk/read";

import type { ChainView } from "./chain";
import type { CycleReport } from "./cycle";
import { potsPace, type Waiting } from "./pot-pace";

/** A NO is recorded only this long after the deadline (the program's rule). */
export const NO_AFTER_DEADLINE_SECS = 60n;

export type Pace = {
  /** Why the next cycle runs at the old cadence; null when it may wait. */
  hot: string | null;
  /** Chain seconds until the next turn of a rule on the clock; null when none is ahead. */
  dueInSecs: number | null;
  /** The slot the head batch was read at (the bound on the next signalled slot: wake-slot.ts); null when unknown. */
  slot: number | null;
};

type Acts = Pick<CycleReport, "counts" | "settle" | "contest" | "pool"> & Partial<Pick<CycleReport, "cake">>;

const tried = (r: Acts) => r.counts.resolved + r.counts.wouldResolve + r.counts.refused + r.counts.failed > 0;
const settling = (r: Acts) =>
  Object.values(r.settle.pending).some((n) => n > 0) ||
  r.settle.landed + r.settle.wouldSend + r.settle.refused + r.settle.failed > 0;
/** The last run of the pots sent something (a landed, refused, failed or dry-run step): their work is going on. */
const potsActed = (r: Acts) => {
  const run = r.cake;
  const p = run && "pots" in run ? run.pots : null;
  return p ? p.landed + p.refused + p.failed + p.wouldSend > 0 : false;
};
const pooled = (r: Acts) => r.pool !== null && ("error" in r.pool || r.pool.landed + r.pool.failed > 0);

export function paceOf(
  view: Pick<ChainView, "campaigns" | "chain" | "behind" | "contextSlot" | "pots">,
  report: Acts,
  waiting?: Waiting,
  calm = false,
): Pace {
  const now = view.chain.unixTimestamp;
  const statuses = view.campaigns.map((c) => c.campaign);
  const open = statuses.filter((c) => c.status === Status.Open);
  const pots = potsPace(view.pots, view.chain, waiting, calm);
  const rules: [boolean, string][] = [
    [view.behind === true, "slot"],
    [tried(report), "attempt"],
    [settling(report), "settlement"],
    [report.contest !== null, "contest"],
    [pooled(report), "pool"],
    [open.some((c) => c.kind !== ReaderKind.PriceTouch), "kind"],
    // Sprint 52 (the fix round, red team H2): a pot is hot only while a step of it is due or near, or while the last run of the pots
    // was sending (pot-pace.ts); a pot waiting for its deadline, its review or its own back-off takes the idle cadence.
    [pots.hot || (pots.work && (potsActed(report) || report.cake == null)), "pot"],
    [open.some((c) => now >= c.deadlineAt), "deadline"],
    [statuses.some((c) => c.status === Status.Contested || c.status === Status.Settling), "status"],
  ];
  const turns = [
    ...open.map((c) => c.deadlineAt + NO_AFTER_DEADLINE_SECS),
    ...statuses.filter((c) => c.status === Status.InReview).map((c) => c.reviewEndsAt),
    ...pots.turns,
  ].filter((at) => at > now);
  const next = turns.length > 0 ? turns.reduce((a, b) => (b < a ? b : a)) : null;
  const slot = view.contextSlot ?? view.chain.slot;
  return {
    hot: rules.find(([on]) => on)?.[1] ?? null,
    dueInSecs: next === null ? null : Number(next - now),
    slot: slot === null || slot === undefined ? null : Number(slot),
  };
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

/**
 * A wait that a poke ends early, never before its floor; pokes before a wait begins are kept for it. Each poke may
 * carry a slot: `takeSlot` hands over the highest one since the last take (null when none came).
 */
export function createPokeWait() {
  let pending = false;
  let onPoke: (() => void) | null = null;
  let slot: number | null = null;
  return {
    poke(at: number | null = null) {
      if (at !== null && (slot === null || at > slot)) slot = at;
      pending = true;
      onPoke?.();
    },
    takeSlot(): number | null {
      const out = slot;
      slot = null;
      return out;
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
