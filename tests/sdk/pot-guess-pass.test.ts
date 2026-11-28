/**
 * Purpose: the SDK's mirror of the guess pot's radii and brackets (Sprint 53, the pair pass; read/math/pot-guess-pass.ts, the mirror of
 *          math/pot_guess_grid.rs, guess_pass.rs `radii` and guess_count.rs `move_bracket`): the closed form of the sorted distinct distances
 *          (`guessCandidates`: len, rank, k-th, `isCandidate`, the median `bisect`) against a plain list of every point's distance, on
 *          random grids with the value on, between, below and above the grid; a pass carries the claim beside the median only when it is
 *          strictly inside the bracket, a distance of the grid and not the median; and a search with ANY claims (the right one, zero, a
 *          huge one, random ones) confirms the right radius in at most floor(log2(distinct distances)) + 1 passes, 21 on a 2^20-point
 *          grid, and ends at the pass a right claim lands. Needs no binary. Filter: `bun test tests/ -t "the pair pass in the SDK"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

function lcg(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

/** Every point's distance from `m`, sorted and distinct (the definition the closed form must equal). */
const distances = (g: R.GuessGrid, m: bigint): bigint[] => {
  const all = new Set<bigint>();
  for (let v = g.min; v <= g.max; v += g.step) all.add(v > m ? v - m : m - v);
  return [...all].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
};

/** A search for `right`: each pass's verdicts by the radius tried; `claim` is asked for each pass. Returns the passes taken and the radii tried. */
function search(cands: R.GuessCandidates, right: bigint, claim: (pass: number) => bigint) {
  let bracket = R.FIRST_BRACKET;
  const tried: bigint[][] = [];
  for (let pass = 1; pass <= 64; pass++) {
    const { first, second } = R.guessPassRadii(cands, claim(pass), bracket);
    const radii = second === null ? [first] : [first, second];
    tried.push(radii);
    const verdicts = radii.map((radius) => ({
      radius,
      verdict: (radius === right ? "Confirmed" : radius < right ? "TooSmall" : "TooLarge") as R.RadiusVerdict,
    }));
    if (verdicts.some((v) => v.verdict === "Confirmed")) return { passes: pass, tried };
    bracket = R.moveBracket(bracket, verdicts);
  }
  throw new Error("no radius in 64 passes");
}

describe("the pair pass in the SDK", () => {
  test("the closed form of the distances equals the list, on random grids and values on, between, below and above", () => {
    const next = lcg(5311);
    for (let k = 0; k < 300; k++) {
      const step = BigInt(next(7) + 1);
      const min = BigInt(next(50));
      const n = BigInt(next(40) + 2);
      const grid = { min, max: min + step * (n - 1n), step };
      const m = BigInt(next(Number(min + step * n + 60n))) - (next(4) === 0 ? 30n : 0n);
      const cands = R.guessCandidates(grid, m < 0n ? 0n : m);
      const list = distances(grid, m < 0n ? 0n : m);
      expect(cands.len).toBe(BigInt(list.length));
      list.forEach((d, i) => expect(cands.kth(BigInt(i + 1))).toBe(d));
      expect([cands.kth(0n), cands.kth(cands.len + 1n)]).toEqual([null, null]);
      for (let r = -2n; r <= list[list.length - 1]! + 2n; r++) {
        expect(cands.rankLe(r)).toBe(BigInt(list.filter((d) => d <= r).length));
        expect(cands.isCandidate(r)).toBe(list.includes(r));
      }
      // The median of the distances strictly inside a bracket, the lower of two.
      for (let b = 0; b < 12; b++) {
        const lo = BigInt(next(Number(list[list.length - 1]! + 3n))) - 1n;
        const hi = next(3) === 0 ? R.I128_MAX : lo + 1n + BigInt(next(40));
        const inside = list.filter((d) => d > lo && d < hi);
        expect(cands.bisect(lo, hi)).toBe(
          inside.length === 0 ? null : inside[Math.floor((inside.length + 1) / 2) - 1]!,
        );
      }
    }
  });

  test("a pass carries the claim beside the median only strictly inside the bracket, on a distance of the grid and not the median", () => {
    const grid = { min: 100n, max: 200n, step: 10n };
    const cands = R.guessCandidates(grid, 150n); // distances 0, 10, 20, 30, 40, 50
    const median = cands.bisect(R.FIRST_BRACKET.lo, R.FIRST_BRACKET.hi)!;
    expect(median).toBe(20n);
    const pass = (claim: bigint, bracket = R.FIRST_BRACKET) => R.guessPassRadii(cands, claim, bracket);
    expect(pass(40n)).toEqual({ first: 40n, second: 20n });
    expect(pass(20n)).toEqual({ first: 20n, second: null }); // the median is the median
    expect(pass(25n)).toEqual({ first: 20n, second: null }); // not a distance of the grid
    expect(pass(-5n)).toEqual({ first: 20n, second: null });
    expect(pass(10n ** 30n)).toEqual({ first: 20n, second: null });
    // Inside a narrowed bracket (20, 50): the median of {30, 40} is 30; a claim at or below 20, or at 50 or more, is not tried.
    const narrow = { lo: 20n, hi: 50n };
    expect(pass(40n, narrow)).toEqual({ first: 40n, second: 30n });
    expect(pass(20n, narrow)).toEqual({ first: 30n, second: null });
    expect(pass(50n, narrow)).toEqual({ first: 30n, second: null });
    // A bracket with nothing left cannot be searched: the program's `InvariantViolated`.
    expect(() => pass(0n, { lo: 50n, hi: R.I128_MAX })).toThrow();
  });

  test("the bracket only narrows: a too small radius raises the lower end, a too large one lowers the upper end", () => {
    const start = { lo: -1n, hi: R.I128_MAX };
    const one = R.moveBracket(start, [{ radius: 10n, verdict: "TooSmall" }]);
    expect(one).toEqual({ lo: 10n, hi: R.I128_MAX });
    expect(R.moveBracket(one, [{ radius: 5n, verdict: "TooSmall" }])).toEqual(one);
    expect(
      R.moveBracket(one, [
        { radius: 30n, verdict: "TooLarge" },
        { radius: 20n, verdict: "TooLarge" },
      ]),
    ).toEqual({
      lo: 10n,
      hi: 20n,
    });
    expect(R.moveBracket({ lo: 10n, hi: 20n }, [{ radius: 40n, verdict: "TooLarge" }])).toEqual({ lo: 10n, hi: 20n });
  });

  test("any claims confirm the right radius within floor(log2 n) + 1 passes; a right claim ends it at the pass it lands", () => {
    const next = lcg(5312);
    for (let k = 0; k < 200; k++) {
      const step = BigInt(next(5) + 1);
      const n = BigInt(next(300) + 2);
      const grid = { min: 0n, max: step * (n - 1n), step };
      const m = BigInt(next(Number(step * n + 40n)));
      const cands = R.guessCandidates(grid, m);
      const list = distances(grid, m);
      const right = list[next(list.length)]!;
      const bound = R.guessPassBound(cands);
      expect(bound).toBe(Math.floor(Math.log2(list.length)) + 1);
      const claims: ((pass: number) => bigint)[] = [
        () => right,
        () => 0n,
        () => 10n ** 40n,
        () => -1n,
        () => list[0]!,
        () => list[list.length - 1]!,
        () => BigInt(next(Number(step * n))),
        () => list[next(list.length)]!,
        (pass) => (pass === 1 ? 0n : right),
      ];
      for (const claim of claims) {
        const got = search(cands, right, claim);
        expect(got.passes).toBeLessThanOrEqual(bound);
      }
      // A right claim that is usable ends the search at pass 1 (it is tried with the median, or is the median).
      const first = search(cands, right, () => right);
      expect(first.tried[0]).toContain(right);
      expect(first.passes).toBe(1);
    }
  });

  test("the widest grid: 2^20 points, hostile claims, at most 21 passes; the bound is 21 when every distance differs, 20 with the value on the grid", () => {
    const points = 1_048_576n;
    const grid = { min: 90n * 100_000_000n, max: 90n * 100_000_000n + points - 1n, step: 1n };
    // The value just below the grid: every point has its own distance, 2^20 of them, so 21 passes are the most.
    const m = grid.min - 7n;
    // On the grid the two sides share their distances and there are fewer.
    expect(R.guessPassBound(R.guessCandidates(grid, grid.min + 12_345n))).toBe(20);
    const cands = R.guessCandidates(grid, m);
    expect(R.guessPassBound(cands)).toBe(21);
    const next = lcg(5313);
    const worst = [cands.kth(1n)!, cands.kth(cands.len)!, cands.kth(cands.len / 2n)!, cands.kth(7n)!];
    for (const right of [...worst, cands.kth(BigInt(next(1_000_000) + 1))!]) {
      for (const claim of [() => 0n, () => 10n ** 40n, () => right + 1n, () => right, () => worst[next(4)]!]) {
        expect(search(cands, right, claim).passes).toBeLessThanOrEqual(21);
      }
    }
  });
});
