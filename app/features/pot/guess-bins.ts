/**
 * Purpose: the bins of a typed guess's picture (Sprint 52, split from ./guess-strip.tsx so a test reads it without a renderer): the guesses
 *          counted into equal parts of the grid, each guess once, none outside the grid, nothing about a wallet or its money.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
export const BINS = 60;

/** The bins the guesses fall in along the grid (`BINS` equal parts of `[min, max]`), counted. */
export function guessBins(grid: { min: bigint; max: bigint }, guesses: readonly bigint[], bins = BINS): number[] {
  const out = Array<number>(bins).fill(0);
  const span = grid.max - grid.min;
  for (const g of guesses) {
    if (g < grid.min || g > grid.max || span <= 0n) continue;
    const at = Number(((g - grid.min) * BigInt(bins - 1)) / span);
    out[at] = (out[at] ?? 0) + 1;
  }
  return out;
}
