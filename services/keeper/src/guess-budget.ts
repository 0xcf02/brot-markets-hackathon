/**
 * Purpose: the bound on what one guess pot's LATER passes may cost a day (Sprint 52's fix round, red team H1, decision 1; QUESTION-FORMATS-SPEC
 *          1.0.5 section 6.7). Anyone may call `cake_resolve` with a wrong radius, and every pass after it costs one `pot_guess_recount`
 *          and one zero-join `pot_tally` per entry: up to `ceil(log2(points))` passes (20 on the widest grid, 7 on question 79's), and
 *          the program takes no claim at a recount, so the keeper cannot shorten them. The program is NOT changed in this sprint (a recount
 *          that takes a claim is carried to Sprint 53): the keeper bounds itself. A pot's passes from the second on send at most
 *          `PASS_SENDS_PER_DAY` transactions a UTC day of chain time (the first pass, the one the keeper's own claim pays, is not bounded);
 *          past it the pot waits for the next day and `daily_bound` is alerted once a day with the figures (entries, passes left, sends
 *          needed, days left before the backstop, whether it fits), so a person hears of it while there is time.
 *          [PROP] 200 sends a day: a worst case of 20 passes over 200 entries is 20 x (20 tallies' transactions + 1 recount) = 420 sends,
 *          about 3 days, inside the 7-day review of the question's own windows and far inside the 30-day backstop; about 1,000 calls a
 *          day (a twelfth of the free plan's budget) for the one pot. 20,000 entries cannot finish 20 passes at any bound the plan can pay
 *          (40,020 sends): the pot is refunded at the backstop, alerted (docs: deploy/vps/runbooks/guess-pass.md, the worst cases).
 *          The count is in the keeper's memory: a restart starts the day again (the program, not this bound, decides what is paid).
 *          Sprint 53 (red team M2): the bound is a SETTING (`KEEPER_GUESS_PASS_SENDS_PER_DAY`, 20 to 1,000, default 200), and the runbook gives the
 *          entries each grid finishes inside the backstop at each value.
 * Version: 0.3.0 (Sprint 53: the setting; 0.2.0, a confirmed pot is never bounded, `atBound`, `nextDay`; 0.1.0)
 * Sprint:  52 (lane qs: the fix round); 53
 */
import type { Address } from "@solana/kit";
import type { ChainTime } from "@brot/sdk/read";

import { gridPoints, guessDone, guessLimitAt, isPassStage, passBound } from "./guess-plan";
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
 * pot is never bounded: the bound is for the passes, and the one `pot_finalize` the pot exists for is never held by it.
 */
export const bounded = (at: PotAt): boolean => at.pot.guess.pass >= 2 && !guessDone(at);

/** How many more transactions the pot's passes may send today. */
export const sendsLeft = (holder: object, pot: string, now: bigint): number =>
  Math.max(0, perDayOf(holder) - countOf(holder, pot, now).sends);

/** The first second of the UTC day after the one `now` is in: when the day's bound is lifted. */
export const nextDay = (now: bigint): bigint => (now / DAY + 1n) * DAY;

/**
 * Whether `at` is a guess pot in its passes that has spent today's bound: its duties wait for `nextDay` (pot-waiting.ts, pot-duty.ts). Never
 * once the backstop's moment has come: the pot is then finalized as a refund, and `pot_finalize` is never held by the bound.
 */
export function atBound(holder: object, at: PotAt, chain: ChainTime): boolean {
  if (!isPassStage(at) || !bounded(at) || sendsLeft(holder, at.address, chain.unixTimestamp) > 0) return false;
  const final = finalMoment(at, chain);
  return final === null || chain.unixTimestamp < guessLimitAt(final);
}

/** `n` transactions of the pot's pass work were sent. */
export const noteSends = (holder: object, pot: string, now: bigint, n: number) => void (countOf(holder, pot, now).sends += n);

/**
 * The figures a `daily_bound` alert carries: the work left at the worst (every remaining pass counts every entry once, each
 * `batch` tallies a transaction, plus one recount a pass), what that is in days at the bound, and the days before the backstop.
 */
export function boundFigures(at: PotAt, now: bigint, batch: number, final: bigint | null, perDay = PASS_SENDS_PER_DAY) {
  const left = Math.max(0, passBound(gridPoints(at.cake!)) - (at.pot.guess.pass - 1)) + 1; // the running pass and the ones after it
  const worst = left * (Math.ceil(at.pot.entryCount / Math.max(1, batch)) + 1);
  const days = Math.ceil(worst / perDay);
  const daysLeft = Number(((final === null ? now : guessLimitAt(final)) - now) / DAY); // the backstop: 30 days after the question became final
  return {
    ...{ pot: at.address as Address, pass: at.pot.guess.pass, entries: at.pot.entryCount, passes_left: left },
    ...{ worst_sends_left: worst, per_day: perDay, days_needed: days, days_left: daysLeft, fits: days <= daysLeft ? "yes" : "no" },
  };
}
