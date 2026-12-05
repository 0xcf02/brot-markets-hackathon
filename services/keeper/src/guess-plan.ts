/**
 * Purpose: the plan of a typed guess's pot while it is in review (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2; Sprint 52, lane qs;
 *          lane qp's interface sections 4 to 6), pure, from the pot's stored account and its entries: the keeper claimed a radius in
 *          `cake_resolve` (cake-resolve.ts) and the pot runs PASSES over its entries. Once the question is final: while the pass runs
 *          (`guess_state` 1) every entry's joins are tallied in pages, which counts the entry once into the pass, and a LATER pass counts an
 *          entry already read with a tally of zero joins; when the pass fails (`guess_state` 2) the step is `pot_guess_recount`, which
 *          starts the next pass at the program's own median radius; once confirmed (`guess_state` 3), or the pot has no entry, the
 *          ordinary `pot_finalize`. Thirty days after the question's FINAL moment (the ordinary backstop, lane qp's fix round: no pass can start
 *          before the question is final, so a limit counted from the resolution would refund a pot under a 30-day review window) with the radius
 *          still unconfirmed the pot is finalized as a Refund with no tally (`pot_finalize` takes the backstop itself).
 *          A pot with the Cake's state not resolved, a void, or a question not final yet has nothing here.
 * Version: 0.2.0 (Sprint 53: the ride of `pot_finalize` on the last count; 0.1.0)
 * Sprint:  52 (lane qs); 53
 */
import type { Address } from "@solana/kit";
import {
  CakeState,
  Format,
  guessCandidates,
  guessPassBound,
  QUESTION_CONSTANTS,
  Status,
  VoidReason,
  type Cake,
} from "@brot/sdk/read";

import type { PotAt, PotEntryAt } from "./pot-chain";
import type { PotStep } from "./pot-plan";

/** The steps one round of a pot's pass takes (pot-round.ts): a pass with this many entries left or fewer is on its LAST count. */
export const ROUND_STEPS = 24;

/** `Pot.guess_state` (interface section 7). */
export const GUESS_RUNNING = 1;
export const GUESS_FAILED = 2;
export const GUESS_CONFIRMED = 3;

export const isGuessCake = (cake: Pick<Cake, "format">): boolean => cake.format === Format.Guess;

/**
 * The grid of a guess Cake: `guessMin`, `guessMax` and `guessStep` (the Cake's own fields for F7; `targets` is F8's and is ZERO on a guess Cake the
 * program wrote, which is what made `passBound` 0 on every real pot: red team M3 of Sprint 53's delta).
 */
export const gridOf = (cake: Pick<Cake, "content">) => ({
  min: cake.content.guessMin,
  max: cake.content.guessMax,
  step: cake.content.guessStep,
});

/** The grid's points: `(max - min) / step + 1`, 0 when the Cake's grid is not one (the program refuses such an opening). */
export function gridPoints(cake: Pick<Cake, "content">): bigint {
  const { min, max, step } = gridOf(cake);
  if (min === undefined || max === undefined || step === undefined || step <= 0n || max <= min) return 0n;
  return (max - min) / step + 1n;
}

/**
 * The most passes after the first one (Sprint 53, the pair pass): the program's bound on the passes in all is `floor(log2(distinct distances)) + 1`
 * whatever the claims (the SDK's `guessPassBound`, 21 on 2^20 points; every pass carries the median beside the claim), so `floor(log2 n)` follow the
 * first. The distances are those of the grid's points from the measured value (the Cake's first record); a Cake with no usable measure, or a
 * grid that is not one, falls back to the grid's points, an upper bound of the distances.
 */
export function passBound(cake: Pick<Cake, "content" | "records">): number {
  const { min, max, step } = gridOf(cake);
  const measured = cake.records?.[0]?.measure ?? 0n; // a Cake read has its records; a fake may not
  if (min !== undefined && max !== undefined && step !== undefined && step > 0n && max > min && measured > 0n)
    return guessPassBound(guessCandidates({ min, max, step }, measured)) - 1;
  const points = gridPoints(cake);
  return points <= 1n ? 0 : points.toString(2).length - 1; // floor(log2 points)
}

/** A pot of the typed guess whose Cake is decided with a winner side (not a void): the passes apply. */
export const isGuessPot = (at: PotAt): boolean =>
  at.cake !== null && at.cake.format === Format.Guess && at.cake.state === CakeState.Resolved;

/** Whether the pot is in a pass state the keeper drives: a guess pot, resolved, not voided. */
export const guessActive = (at: PotAt): boolean => isGuessPot(at) && at.pot.voidReason === VoidReason.None;

/** A guess pot in the stage of its passes (in review or contested, not yet finalized): its entries may be listed once a run. */
export const isPassStage = (at: PotAt): boolean =>
  guessActive(at) && (at.pot.status === Status.InReview || at.pot.status === Status.Contested);

/**
 * The entries as they stand after the tallies that landed (pure; the keeper lists a pass's entries once a run, not once a round: red team H1): a
 * first-pass page moves the entry's `joinsTallied` to the page's end, and the page that reaches its `joinCount` COUNTS the entry into the running pass
 * in the same call (`pot_tally.rs`: `guess_count::count`), so its `pass` is the pot's (the fix round, red team L1 and differential L1: it was left at 0,
 * so the next round of the same pass planned a zero-join tally for it, which the program refuses as `RecountNotAllowed`: 16 refusals on 200 guesses,
 * a simulation each, a back-off on the key the next pass's real count uses, and no `pot_finalize` on the last count). A zero-join tally of a later
 * pass sets the entry's pass too.
 */
export function afterLanded(entries: readonly PotEntryAt[], landed: readonly PotStep[], pass: number): PotEntryAt[] {
  const tallies = landed.filter((s): s is Extract<PotStep, { kind: "tally" }> => s.kind === "tally");
  return entries.map((own) => {
    const mine = tallies.filter((s) => s.baker === own.entry.baker && s.answer === own.entry.answer);
    if (mine.length === 0) return own;
    const joinsTallied = Math.max(own.entry.joinsTallied, ...mine.filter((s) => !s.recount).map((s) => s.to));
    const counted = mine.some((s) => s.recount === true) || (joinsTallied >= own.entry.joinCount && joinsTallied > own.entry.joinsTallied);
    return { ...own, entry: { ...own.entry, joinsTallied, pass: counted ? Math.max(own.entry.pass, pass) : own.entry.pass } };
  });
}

/** The radius is confirmed, or there is nothing to count (no entry). */
export const guessDone = (at: PotAt): boolean => at.pot.guessState === GUESS_CONFIRMED || at.pot.entryCount === 0;

/** Entries read fully whose pass is older than the pot's: each needs a tally of zero joins in a later pass. */
export function recountEntries(at: PotAt, entries: readonly PotEntryAt[] | null): PotEntryAt[] {
  if (entries === null || at.pot.guessState !== GUESS_RUNNING) return [];
  return entries.filter((e) => e.entry.joinsTallied === e.entry.joinCount && e.entry.pass < at.pot.guess.pass);
}

/** Whether a later pass is running and counting the entries again: they must be listed. */
export const needsRecountEntries = (at: PotAt): boolean =>
  guessActive(at) && at.pot.guessState === GUESS_RUNNING && at.pot.guess.pass >= 2;

/** The moment an unconfirmed radius is finalized as a Refund: the ordinary backstop, 30 days after the question became final (`final`). */
export const guessLimitAt = (final: bigint): bigint => final + BigInt(QUESTION_CONSTANTS.POT_FINALIZE_LIMIT_SECS);

/**
 * The steps of a guess pot in review once its question is final (`final` true), apart from the pages of the first pass's tally,
 * which pot-plan.ts keeps. `pages` are those pages, given back with them when the pass runs.
 */
export function guessSteps(
  at: PotAt,
  entries: readonly PotEntryAt[] | null,
  now: bigint,
  pages: PotStep[],
  final: bigint,
): PotStep[] {
  const pot: Address = at.address;
  if (!guessActive(at)) return pages;
  if (!guessDone(at) && now >= guessLimitAt(final)) return [{ kind: "finalize", pot }]; // the backstop: Refund, no tally
  if (at.pot.guessState === GUESS_FAILED) return [{ kind: "guessRecount", pot }];
  if (guessDone(at)) return pages; // the tally of every join is the plan's; then the finalize
  const zero = recountEntries(at, entries).map(
    ({ entry }): PotStep => ({
      ...{ kind: "tally", pot, baker: entry.baker, answer: entry.answer },
      ...{ from: 0, to: 0, recount: true }, // the entry's joins were all read: a recount pass passes none (buildPotTally)
    }),
  );
  return [...pages, ...zero];
}

/**
 * The `pot_finalize` that rides the LAST count's transaction (Sprint 53, red team I4): when every step the plan has left is a page of the
 * tally (`steps`), all of them in this round (`eligible`), the last transaction's counts end the pass, and if they confirm the radius the
 * `pot_finalize` after them passes its simulation in the same transaction; if they do not, the landing's own simulation drops it (a refused
 * ride is no step, no try and no back-off: its key is its own) and the counts go alone. It saves the round that read the pot again.
 */
export function rideFinalize(at: PotAt, steps: readonly PotStep[], eligible: readonly PotStep[]): PotStep | null {
  if (!isPassStage(at) || at.pot.guessState !== GUESS_RUNNING || eligible.length === 0) return null;
  if (steps.length > eligible.length || !eligible.every((s) => s.kind === "tally")) return null;
  return { kind: "finalize", pot: at.address, ride: true };
}

/**
 * Whether a guess pot in its passes is on its LAST count: at most one round of entries is left to count (a failed pass counts them all again), so
 * the next round ends the pass and `pot_finalize` rides it (`rideFinalize`). The day's call budget (call-budget.ts) never holds that count.
 */
export function onLastCount(at: PotAt): boolean {
  const left = at.pot.guessState === GUESS_FAILED ? at.pot.entryCount : at.pot.entryCount - at.pot.guess.entriesPassed;
  return left <= ROUND_STEPS;
}
