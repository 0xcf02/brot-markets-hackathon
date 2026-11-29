/**
 * Purpose: the radii a guess pot's passes try, and how the bracket moves (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 53, the pair pass): the SDK's
 *          mirror of programs/brot-markets/src/math/pot_guess_grid.rs (the sorted distinct distances of the grid's points from the measured value,
 *          in closed form: `guessCandidates`, its rank, k-th, median `bisect` and `isCandidate`) and of instructions/pots/guess_pass.rs `radii`
 *          and guess_count.rs `move_bracket` (a pass carries the caller's claim beside the program's median when the claim is a distance the
 *          grid has, strictly inside the bracket and not the median; a verdict moves the bracket). Whatever the claims, the passes in all are at most
 *          `guessPassBound` = floor(log2(distinct distances)) + 1 (21 on 2^20 points), and a right claim ends the search at the pass it lands. Pure;
 *          pinned by tests/sdk/rust-bodies-pinned-53.ts and brute-forced against a list of the distances in tests/sdk/pot-guess-pass.test.ts.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { refuse } from "../errors";
import { guessPoints, type GuessGrid } from "../validate/pot-guess-grid";
import { I128_MAX } from "./integers";
import type { RadiusVerdict } from "./pot-guess";

/** A run of distances `first, first + step, ...` (`count` of them). */
type Run = { first: bigint; count: bigint };

const upTo = (run: Run, r: bigint, step: bigint): bigint => {
  if (run.count === 0n || r < run.first) return 0n;
  const n = (r - run.first) / step + 1n;
  return n < run.count ? n : run.count;
};
const at = (run: Run, j: bigint, step: bigint): bigint => run.first + j * step;
const nonNegative = (v: bigint): bigint => (v < 0n ? refuse("MathOverflow") : v);

/** The sorted distinct distances of the grid's points from the measured value (`Candidates`). */
export type GuessCandidates = {
  /** How many distinct distances there are. */
  len: bigint;
  /** How many are at most `r` (a negative `r` has none). */
  rankLe: (r: bigint) => bigint;
  /** The `k`-th smallest, `k` from 1; `null` out of range. */
  kth: (k: bigint) => bigint | null;
  /** The radius the program tries next in the bracket `(lo, hi)`, both ends excluded: the lower median of the distances still possible, or `null`. */
  bisect: (lo: bigint, hi: bigint) => bigint | null;
  /** Whether `r` is one of the distances: the only radii a pass can confirm. */
  isCandidate: (r: bigint) => boolean;
};

/** The closed form of the distances (`candidates`): one run, two runs that coincide, or two that interleave. */
export function guessCandidates(grid: GuessGrid, measured: bigint): GuessCandidates {
  const n = guessPoints(grid) ?? refuse("MathOverflow");
  const step = grid.step;
  const oneSide = (above: boolean): Run[] => [
    { first: nonNegative(above ? measured - grid.max : grid.min - measured), count: n },
  ];
  let runs: Run[];
  let aligned = false;
  const off = measured - grid.min;
  const left = off >= 0n ? (off / step + 1n < n ? off / step + 1n : n) : -1n;
  if (left < 0n) runs = oneSide(false);
  else if (left === n) runs = oneSide(true);
  else {
    const reach = (count: bigint) => grid.min + count * step;
    const a = nonNegative(measured - reach(left - 1n));
    const b = nonNegative(reach(left) - measured);
    const [lo, hi] = [
      { first: a, count: left },
      { first: b, count: n - left },
    ];
    if (a === 0n) runs = [{ first: 0n, count: lo.count > hi.count + 1n ? lo.count : hi.count + 1n }];
    else if (a === b) runs = [{ first: a, count: lo.count > hi.count ? lo.count : hi.count }];
    else {
      runs = a < b ? [lo, hi] : [hi, lo];
      aligned = true;
    }
  }
  const len = runs.reduce((sum, r) => sum + r.count, 0n);
  const rankLe = (r: bigint): bigint => (r < 0n ? 0n : runs.reduce((sum, run) => sum + upTo(run, r, step), 0n));
  const kth = (k: bigint): bigint | null => {
    if (k === 0n || k > len) return null;
    if (!aligned) return at(runs[0]!, k - 1n, step);
    const [low, high] = runs as [Run, Run];
    const pairs = low.count < high.count ? low.count : high.count;
    if (k <= pairs * 2n) return at((k - 1n) % 2n === 0n ? low : high, (k - 1n) / 2n, step);
    return at(low.count > high.count ? low : high, pairs + (k - pairs * 2n - 1n), step);
  };
  return {
    len,
    rankLe,
    kth,
    isCandidate: (r) => r >= 0n && rankLe(r) > rankLe(r - 1n),
    bisect: (lo, hi) => {
      const below = rankLe(lo);
      const rest = (hi === I128_MAX ? len : rankLe(hi - 1n)) - below;
      return rest <= 0n ? null : kth(below + (rest + 1n) / 2n);
    },
  };
}

/** The bracket the failed passes left: a radius known too small below, one known too large above (both ends excluded). */
export type GuessBracket = { lo: bigint; hi: bigint };

/** The first pass's bracket (`begin`): nothing is known. */
export const FIRST_BRACKET: GuessBracket = { lo: -1n, hi: I128_MAX };

/** The radii a pass tries in `bracket` (`radii`): the claim beside the median when usable, the median alone otherwise. */
export function guessPassRadii(
  cands: GuessCandidates,
  claim: bigint,
  bracket: GuessBracket,
): { first: bigint; second: bigint | null } {
  const median = cands.bisect(bracket.lo, bracket.hi) ?? refuse("InvariantViolated");
  const usable = claim > bracket.lo && claim < bracket.hi && claim !== median && cands.isCandidate(claim);
  return usable ? { first: claim, second: median } : { first: median, second: null };
}

/** The bracket after a failed pass whose radii got these verdicts (`move_bracket`: it only narrows). */
export function moveBracket(
  bracket: GuessBracket,
  tried: readonly { radius: bigint; verdict: RadiusVerdict }[],
): GuessBracket {
  let { lo, hi } = bracket;
  for (const { radius, verdict } of tried) {
    if (verdict === "TooSmall" && radius > lo) lo = radius;
    if (verdict === "TooLarge" && radius < hi) hi = radius;
  }
  return { lo, hi };
}

/** The most passes a pot's search takes whatever the claims: floor(log2(distinct distances)) + 1 (21 on 2^20 points). */
export function guessPassBound(cands: GuessCandidates): number {
  return cands.len === 0n ? 0 : cands.len.toString(2).length;
}
