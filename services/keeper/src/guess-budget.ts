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
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import type { Address } from "@solana/kit";

import { gridPoints, guessLimitAt, passBound } from "./guess-plan";
import type { PotAt } from "./pot-chain";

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

/** Whether the pass work from the second pass on is bounded for this pot now (the first pass never is). */
export const bounded = (at: PotAt): boolean => at.pot.guess.pass >= 2;

/** How many more transactions the pot's passes may send today. */
export const sendsLeft = (holder: object, pot: string, now: bigint): number =>
  Math.max(0, PASS_SENDS_PER_DAY - countOf(holder, pot, now).sends);

/** `n` transactions of the pot's pass work were sent. */
export const noteSends = (holder: object, pot: string, now: bigint, n: number) => void (countOf(holder, pot, now).sends += n);

/**
 * The figures a `daily_bound` alert carries: the work left at the worst (every remaining pass counts every entry once, each
 * `batch` tallies a transaction, plus one recount a pass), what that is in days at the bound, and the days before the backstop.
 */
export function boundFigures(at: PotAt, now: bigint, batch: number, final: bigint | null) {
  const left = Math.max(0, passBound(gridPoints(at.cake!)) - (at.pot.guess.pass - 1)) + 1; // the running pass and the ones after it
  const worst = left * (Math.ceil(at.pot.entryCount / Math.max(1, batch)) + 1);
  const days = Math.ceil(worst / PASS_SENDS_PER_DAY);
  const daysLeft = Number(((final === null ? now : guessLimitAt(final)) - now) / DAY); // the backstop: 30 days after the question became final
  return {
    ...{ pot: at.address as Address, pass: at.pot.guess.pass, entries: at.pot.entryCount, passes_left: left },
    ...{ worst_sends_left: worst, per_day: PASS_SENDS_PER_DAY, days_needed: days, days_left: daysLeft, fits: days <= daysLeft ? "yes" : "no" },
  };
}
