/**
 * Purpose: how a round's steps are cut into transactions' worth (Sprint 50's pot round, Sprint 53's fix round): `chunks` from the start, and
 *          `chunksFromEnd` for a round that carries a rider (`pot_finalize` after the pass's last count, guess-plan.ts `rideFinalize`): cut from the
 *          END, so the rider is always in the last count's transaction and never alone in one of its own (coordinator L3: a last round of exactly 10
 *          or 20 counts sent the finalize in a second transaction, after the counts had landed). Pure.
 * Version: 0.1.0
 * Sprint:  50; 53 (lane qs: the fix round)
 */

/** `list` cut into chunks of `size` from its start. */
export const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** `list` cut into chunks of `size` from its end: the last chunk is full, the first takes what is left over (the order of the steps is kept). */
export const chunksFromEnd = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(Math.max(0, list.length - (i + 1) * size), list.length - i * size),
  ).reverse();
