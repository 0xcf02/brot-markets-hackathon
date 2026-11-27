/**
 * Purpose: a guess question's grid in the SDK, the mirror of programs/brot-markets/src/math/pot_guess_grid.rs (QUESTION-FORMATS-SPEC 1.0.6
 *          section 6.7; Sprint 52): the grid's point count, whether a guess is a point of it (`GuessOffGrid` when not), and the
 *          sorted distinct distances of its points from a measured value in closed form (a claimed radius can be right only
 *          between the nearest and the farthest of them; a failed pass brackets the next radius). All in bigints, no sorting.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
/** The most points a guess grid has (`GUESS_MAX_POINTS`, 2^20; constants/questions.rs, a u128): the passes a wrong claim can cost are then at most 20. */
export const GUESS_MAX_POINTS = 1_048_576n;

export type GuessGrid = { min: bigint; max: bigint; step: bigint };

/** The number of grid points (`(max - min) / step + 1`), or `null` for a grid that is not one. */
export function guessPoints(g: GuessGrid): bigint | null {
  if (g.min < 0n || g.max <= g.min || g.step <= 0n) return null;
  const width = g.max - g.min;
  return width % g.step === 0n ? width / g.step + 1n : null;
}

/** Whether `guess` is a point of the grid: `min + k * step` inside `[min, max]`. */
export const onGuessGrid = (g: GuessGrid, guess: bigint): boolean =>
  guess >= g.min && guess <= g.max && (guess - g.min) % g.step === 0n;
