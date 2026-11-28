/**
 * Purpose: the bound on what one guess pot's LATER passes may cost a day (Sprint 52's fix round, red team H1, decision 1; QUESTION-FORMATS-SPEC
 *          1.0.6 section 6.7). Anyone may call `cake_resolve` with a wrong radius, and every pass after it costs one `pot_guess_recount` and one
 *          zero-join `pot_tally` per entry. Since the pair pass (Sprint 53) every pass carries a claim beside the program's median, so a pot
 *          needs at most `floor(log2(distinct distances)) + 1` passes in all (21 on 2^20 points, 7 on question 79's 101), and the keeper sends its own
 *          right claim in every recount, so a hostile FIRST claim costs one more pass; a wallet that front-runs EVERY recount (one transaction a
 *          pass) brings the claim-less bound back. A pot's passes from the second on send at most `PASS_SENDS_PER_DAY` TRANSACTIONS that landed a UTC
 *          day of chain time (the first pass, the one the keeper's own claim pays, is not bounded here; the day's CALL budget, call-budget.ts, holds
 *          the first pass too); past it the pot waits for the next day and `daily_bound` is alerted once a day with the figures (entries, passes left,
 *          sends needed, days left before the backstop, whether it fits), so a person hears of it while there is time.
 *          [PROP] 200 sends a day: about 1,000 calls a day (a twelfth of the free plan's budget) for the one pot. A pot too large to finish inside the
 *          backstop at that rate (`maxEntries`: 2,396 entries on the widest grid in SOL, claim-less) is refunded at the backstop, alerted
 *          (docs: deploy/vps/runbooks/guess-pass.md, the worst cases). The count is in the keeper's memory: a restart starts the day again (the
 *          program, not this bound, decides what is paid).
 *          Sprint 53 (red team M2): the bound is a SETTING (`KEEPER_GUESS_PASS_SENDS_PER_DAY`, 20 to 1,000, default 200). The fix round: a pass is
 *          counted as the keeper sends it (`passSends`: rounds of 24 steps cut into chunks of 10, USDC 6 a transaction), and the pot held by the
 *          day's call budget is `heldByCalls`.
 * Version: 0.4.0 (Sprint 53's fix round: the real transactions of a pass, the call budget's hold; 0.3.0, the setting; 0.2.0, a confirmed pot is never
 *          bounded, `atBound`, `nextDay`; 0.1.0)
 * Sprint:  52 (lane qs: the fix round); 53
 */
import type { Address } from "@solana/kit";
import { Currency, type ChainTime } from "@brot/sdk/read";

import { callBudgetOf } from "./call-budget";
import { GUESS_RUNNING, guessDone, guessLimitAt, isPassStage, onLastCount, passBound, ROUND_STEPS } from "./guess-plan";
import { claimHeld } from "./guess-radius";
import type { PotAt } from "./pot-chain";
import { finalMoment } from "./pot-plan";

/** Transactions a guess pot's passes from the second on may send in a UTC day of chain time [PROP]. */
export const PASS_SENDS_PER_DAY = 200;
const DAY = 86_400n;

type Count = { day: bigint; sends: number };
const book = new WeakMap<object, Map<string, Count>>();
const countOf = (holder: object, pot: string, now: bigint): Count => {
  const all = book.get(holder) ?? book.set(holder, new Map()).get(holder)!;
  const day = now / DAY;
  const known = all.get(pot);
  if (known !== undefined && known.day === day) return known;
  const fresh = { day, sends: 0 };
  all.set(pot, fresh);
  return fresh;
};

/** The bound's own setting, per holder (the keeper's memory); a holder with none has `PASS_SENDS_PER_DAY`. */
const limits = new WeakMap<object, number>();
/** `KEEPER_GUESS_PASS_SENDS_PER_DAY` bounds. 20: a pot of 200 entries needs 21 a pass. 1,000: about 5,000 calls, over a third of the free plan's day. */
export const [MIN_PASS_SENDS_PER_DAY, MAX_PASS_SENDS_PER_DAY] = [20, 1_000];

/** The day's bound of `holder`: its setting, else the default. */
export const perDayOf = (holder: object): number => limits.get(holder) ?? PASS_SENDS_PER_DAY;

/** Sets `holder`'s bound. */
export const setPerDay = (holder: object, n: number) => void limits.set(holder, n);

/**
 * `KEEPER_GUESS_PASS_SENDS_PER_DAY` (Sprint 53, red team M2): unset or empty is the default (200); a whole number from 20 to 1,000 is the bound;
 * anything else is REFUSED (throws, as the race cap's does), with the reason. The runbook (guess-pass.md) says what each value gives per grid.
 */
export function perDayFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.KEEPER_GUESS_PASS_SENDS_PER_DAY ?? "").trim();
  if (raw === "") return PASS_SENDS_PER_DAY;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < MIN_PASS_SENDS_PER_DAY || n > MAX_PASS_SENDS_PER_DAY)
    throw new Error(
      `KEEPER_GUESS_PASS_SENDS_PER_DAY=${raw} is refused: it must be a whole number from ${MIN_PASS_SENDS_PER_DAY} to ${MAX_PASS_SENDS_PER_DAY}`,
    );
  return n;
}

/**
 * Whether the pass work from the second pass on is bounded for this pot now (the first pass never is). Sprint 53 (red team M1): a confirmed
 * pot is never bounded: the bound is for the passes, and the one `pot_finalize` the pot exists for is never held by it. The fix round (red team
 * L2): neither is the pass that carries the keeper's OWN claim (`holder`: the keeper's memory), the pass whose radius is the claim read from the
 * public data: a right claim ends the search at the pass it lands, so that pass is the last one and holding it only pays the winners late (2,000
 * entries: 251 transactions, two days; 5,000: four; 16,000: eleven). A pass that failed with the claim is bounded again (the claim is read anew).
 */
export const bounded = (at: PotAt, holder?: object): boolean =>
  at.pot.guess.pass >= 2 && !guessDone(at) && !(holder !== undefined && carriesOurClaim(holder, at));

/** Whether the running pass's radius is the claim the keeper holds for the pot (guess-radius.ts), the pass its own claim is on. */
function carriesOurClaim(holder: object, at: PotAt): boolean {
  const held = claimHeld(holder, at.address, at.cake!.content.opensAt);
  return at.pot.guessState === GUESS_RUNNING && held !== undefined && held === at.pot.guessRadius;
}

/** How many more transactions the pot's passes may send today. */
export const sendsLeft = (holder: object, pot: string, now: bigint): number =>
  Math.max(0, perDayOf(holder) - countOf(holder, pot, now).sends);

/** The first second of the UTC day after the one `now` is in: when the day's bound is lifted. */
export const nextDay = (now: bigint): bigint => (now / DAY + 1n) * DAY;

/**
 * Whether `at` is in the last day before the backstop (the ordinary 30 days after the question became final): its counts are never held then, by
 * the bound or by the budget (the fix round, red team L2: a pot an hour before its limit with five counts left and the day's bound spent was held until
 * the midnight after the refund). False while the question is not final.
 */
export function inLastDay(at: PotAt, chain: ChainTime): boolean {
  const final = finalMoment(at, chain);
  return final !== null && chain.unixTimestamp >= guessLimitAt(final) - DAY;
}

/** Whether `at`'s later passes have sent today's bound of transactions (and the backstop is more than a day off). */
export const sendsSpent = (holder: object, at: PotAt, chain: ChainTime): boolean =>
  isPassStage(at) && bounded(at, holder) && sendsLeft(holder, at.address, chain.unixTimestamp) === 0 && !inLastDay(at, chain);

/**
 * Whether the day's CALL budget (call-budget.ts) holds `at`'s passes now: a guess pot in its passes, the budget spent, the pot not on its
 * last count (`onLastCount`: at most a round of entries left, the count `pot_finalize` rides) and the backstop more than a day off. The first
 * pass is held too: it is the pot's work that can wait a day; a confirmed pot is never in a pass stage.
 */
export const heldByCalls = (holder: object, at: PotAt, chain: ChainTime): boolean =>
  isPassStage(at) && !guessDone(at) && !onLastCount(at) && callBudgetOf(holder).spent() && !inLastDay(at, chain);

/**
 * Whether `at` is a guess pot in its passes whose duties wait for `nextDay` (pot-waiting.ts, pot-duty.ts): it spent today's bound of
 * transactions, or the day's call budget is spent and it is not on its last count. Never in the last day before the backstop: the pot is then
 * finalized as a refund at the limit, and its last counts are never held by either.
 */
export const atBound = (holder: object, at: PotAt, chain: ChainTime): boolean =>
  sendsSpent(holder, at, chain) || heldByCalls(holder, at, chain);

/** `n` transactions of the pot's pass work were sent. */
export const noteSends = (holder: object, pot: string, now: bigint, n: number) => void (countOf(holder, pot, now).sends += n);

/** A USDC pot lands this many steps a transaction (a token tail makes each step bigger: usdc-land.ts, pot-usdc.ts). */
export const USDC_STEPS_PER_TX = 6;

/**
 * The transactions of ONE later pass over `entries` entries, as the keeper sends them (Sprint 53's fix round, red team M2): the pass's tallies
 * come in rounds of `ROUND_STEPS` (24) steps, each round cut into chunks of `batch` (10) steps, each chunk a transaction in a SOL pot and
 * `ceil(chunk / 6)` in a USDC pot, and one `pot_guess_recount` ends it. A round of 24 is three transactions in SOL (10, 10, 4) and five in
 * USDC (6 + 4, 6 + 4, 4), 25% and 108% over the `ceil(N / b)` that the first runbook counted. pot-round.ts is the code this mirrors; its test
 * (guess-pass-cost.test.ts) counts a real pass through the pot duties and compares.
 */
export function passSends(entries: number, batch: number, usdc: boolean): number {
  const chunk = (steps: number) => (usdc ? Math.ceil(steps / USDC_STEPS_PER_TX) : 1);
  const round = (steps: number) => {
    let total = 0;
    for (let left = steps; left > 0; left -= batch) total += chunk(Math.min(left, batch));
    return total;
  };
  const full = Math.floor(entries / ROUND_STEPS);
  return full * round(ROUND_STEPS) + round(entries - full * ROUND_STEPS) + 1;
}

/** The most entries a grid whose later passes are at worst `passes` finishes inside `days` days at `perDay` transactions a day (the runbook's table). */
export function maxEntries(passes: number, perDay: number, days: number, batch: number, usdc: boolean): number {
  const budget = Math.floor((days * perDay) / Math.max(1, passes)); // the transactions one later pass may cost
  let [lo, hi] = [0, 2 * budget * Math.max(batch, ROUND_STEPS)];
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (passSends(mid, batch, usdc) <= budget) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The figures a `daily_bound` alert carries: the work left at the worst (every remaining pass counts every entry once, as `passSends` counts a
 * pass), what that is in days at the bound, and the days before the backstop.
 */
export function boundFigures(at: PotAt, now: bigint, batch: number, final: bigint | null, perDay = PASS_SENDS_PER_DAY) {
  const left = Math.max(0, passBound(at.cake!) - (at.pot.guess.pass - 1)) + 1; // the running pass and the ones after it
  const worst = left * passSends(at.pot.entryCount, Math.max(1, batch), at.pot.currency === Currency.Usdc);
  const days = Math.ceil(worst / perDay);
  const daysLeft = Number(((final === null ? now : guessLimitAt(final)) - now) / DAY); // the backstop: 30 days after the question became final
  return {
    ...{ pot: at.address as Address, pass: at.pot.guess.pass, entries: at.pot.entryCount, passes_left: left },
    ...{ worst_sends_left: worst, per_day: perDay, days_needed: days, days_left: daysLeft, fits: days <= daysLeft ? "yes" : "no" },
  };
}
