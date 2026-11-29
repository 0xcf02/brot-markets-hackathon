/**
 * Purpose: the keeper's DAY in RPC calls (Sprint 53's fix round, decision D27; red team H1 and M1, differential M1 and M2, coordinator H1): one
 *          budget for the whole keeper, counted where the calls are made (the transport: every read, simulation, send, status check and
 *          rebroadcast, answered or not, as rpc-calls.ts counts them), so the free plan's 13,600 calls a day (for EVERY service on the key)
 *          can no longer be passed by a sum of pots, each inside its own bound. `KEEPER_DAILY_CALLS` (default 12,000 [PROP: the number is the
 *          founder's]) is the day's limit; the day is the UTC day of the machine's clock, counted afresh at its midnight (a restart starts the
 *          day's count again, as the per-pot bound's does). Pot work that CAN WAIT is held once `spent` says so: a guess pot's counting passes
 *          (guess-budget.ts `atBound`, pot-round.ts), and every open pot stops holding the cycle at 15 s (pot-pace.ts); NEVER held: a confirmed
 *          pot's `pot_finalize`, the last count that carries it (a pass with at most one round of entries left), the pots' payments, the
 *          campaigns' duties, the records and resolutions of an open pot (a record missed voids a pot) and the cycle's own reads.
 *          `spent` is not "`used >= limit`": the rest of the day's idle cadence is still to be paid (the head batch, the directory's listing,
 *          the discoveries: 2,461 to 3,608 a day counted with the pace on, 6,072 to 7,584 with it off, day-walk.test.ts), so work is held when
 *          `used + the idle cost of what is left of the day >= limit`, which is what lets a walked day end under the limit and not over it by
 *          the idle hours that follow the hold [PROP: 4,000 a day with the pace on, 8,000 with it off or the pusher waking the keeper every 15 s].
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import type { RpcCalls } from "@brot/sdk/read";

export const DEFAULT_DAILY_CALLS = 12_000;
/** `KEEPER_DAILY_CALLS` bounds: under 1,000 the idle day alone would hold every pot at once; 1,000,000 is no bound at all. */
export const [MIN_DAILY_CALLS, MAX_DAILY_CALLS] = [1_000, 1_000_000];
/** What the rest of an idle day costs at most [PROP]: the highest counted idle day (3,608 with the pace on, 7,584 off) rounded up. */
export const IDLE_CALLS_PACE_ON = 4_000;
export const IDLE_CALLS_PACE_OFF = 8_000;
const DAY_MS = 86_400_000;

export type CallBudget = RpcCalls & {
  /** The day's limit; Infinity for no budget. */
  readonly limit: number;
  /** The calls counted in the UTC day of `nowMs` (default: now). */
  used(nowMs?: number): number;
  /** Whether pot work that can wait is held now: `used` plus the idle cost of the day's remainder reaches the limit. */
  spent(nowMs?: number): boolean;
  /** The first millisecond of the UTC day after `nowMs`: when the hold ends. */
  resumeAtMs(nowMs?: number): number;
};

/** A budget that holds nothing (a keeper made without one, a test). */
export const NO_BUDGET: CallBudget = {
  limit: Infinity,
  count: () => {},
  take: () => null,
  used: () => 0,
  spent: () => false,
  resumeAtMs: (nowMs = Date.now()) => (Math.floor(nowMs / DAY_MS) + 1) * DAY_MS,
};

/**
 * A budget of `limit` calls a UTC day over `inner` (the counter main.ts logs a line a minute from, which it still feeds). `idle`: what an idle
 * day costs at most, the reserve the held work leaves for the rest of the day.
 */
export function createCallBudget(o: {
  limit: number;
  inner?: RpcCalls;
  nowMs?: () => number;
  idle?: number;
}): CallBudget {
  const clock = o.nowMs ?? Date.now;
  const idle = o.idle ?? IDLE_CALLS_PACE_ON;
  let [day, counted] = [Math.floor(clock() / DAY_MS), 0];
  const roll = (nowMs: number) => {
    const today = Math.floor(nowMs / DAY_MS);
    if (today !== day) [day, counted] = [today, 0];
  };
  return {
    limit: o.limit,
    count(method) {
      roll(clock());
      counted++;
      o.inner?.count(method);
    },
    take: () => o.inner?.take() ?? null,
    used(nowMs = clock()) {
      roll(nowMs);
      return counted;
    },
    spent(nowMs = clock()) {
      roll(nowMs);
      const left = (day + 1) * DAY_MS - nowMs;
      return counted + Math.ceil((idle * left) / DAY_MS) >= o.limit;
    },
    resumeAtMs: (nowMs = clock()) => (Math.floor(nowMs / DAY_MS) + 1) * DAY_MS,
  };
}

/** `KEEPER_DAILY_CALLS`: unset or empty is the default; a whole number from 1,000 to 1,000,000 is the limit; anything else is REFUSED (throws). */
export function dailyCallsFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.KEEPER_DAILY_CALLS ?? "").trim();
  if (raw === "") return DEFAULT_DAILY_CALLS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < MIN_DAILY_CALLS || n > MAX_DAILY_CALLS)
    throw new Error(
      `KEEPER_DAILY_CALLS=${raw} is refused: it must be a whole number from ${MIN_DAILY_CALLS} to ${MAX_DAILY_CALLS}`,
    );
  return n;
}

const budgets = new WeakMap<object, CallBudget>();
/** The keeper's budget, kept with its memory (as the per-pot bound's setting is): `NO_BUDGET` when none was set. */
export const callBudgetOf = (holder: object): CallBudget => budgets.get(holder) ?? NO_BUDGET;
export const setCallBudget = (holder: object, budget: CallBudget) => void budgets.set(holder, budget);
