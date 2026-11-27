/**
 * Purpose: the guess pot's right radius in the SDK (Sprint 52, rule (a): the band on weighted stake; the function lane qs's keeper claims
 *          in `cake_resolve`): `rightGuessRadius` is the least distance whose cumulative weighted early stake reaches 10% of the total
 *          (everyone at the boundary distance included), against a sort on random entries; `radiusVerdict` Confirmed there, TooSmall just
 *          below and TooLarge above only when the next distance is one more; no early money is radius 0; `guessEntryWeighted` weighs each
 *          join at its own time (the floor, at least 1) and leaves a late one out; the red team's late nearest guess (RT-2) gets the
 *          weighted band's result. Needs no binary. Filter: `bun test tests/ -t "the guess pot's right radius"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

/** A small deterministic generator (a test's own; no `Math.random`). */
function lcg(seed: number) {
  let s = seed >>> 0;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

/** The sort the program's rule is: nearest first, a whole distance at a time, until `weighted * 10,000 >= total * 1,000`. */
function bySort(entries: readonly R.GuessStake[], measured: bigint): bigint {
  const total = entries.reduce((a, e) => a + e.weighted, 0n);
  if (total === 0n) return 0n;
  const distances = [...new Set(entries.map((e) => R.guessDistance(e.guess, measured)))].sort((a, b) =>
    a < b ? -1 : 1,
  );
  let within = 0n;
  for (const d of distances) {
    within += entries.filter((e) => R.guessDistance(e.guess, measured) === d).reduce((a, e) => a + e.weighted, 0n);
    if (within * 10_000n >= total * 1_000n) return d;
  }
  throw new Error("no radius");
}

describe("the guess pot's right radius", () => {
  test("the least distance whose weighted stake reaches the share, against a sort, on random pots", () => {
    const next = lcg(5201);
    for (let pot = 0; pot < 400; pot++) {
      const measured = BigInt(next(2_000) + 100);
      const entries = Array.from({ length: next(30) + 1 }, () => ({
        guess: BigInt(next(2_000) * 1),
        weighted: BigInt(next(5) === 0 ? 0 : next(1_000) + 1),
      }));
      const right = R.rightGuessRadius(entries, measured);
      expect(right).toBe(bySort(entries, measured));
      const total = entries.reduce((a, e) => a + e.weighted, 0n);
      if (total === 0n) continue;
      // The verdict at the radius is Confirmed; one distance nearer is too small (when there is one).
      const sums = (radius: bigint) => {
        const s = R.emptyGuessSums();
        for (const e of entries)
          R.addGuessJoin(
            s,
            { guess: e.guess, amount: e.weighted, turbo: 0n, weighted: e.weighted, weightedTurbo: 0n },
            measured,
            radius,
          );
        return s;
      };
      expect(R.radiusVerdict(sums(right), total)).toBe("Confirmed");
      if (right > 0n) expect(R.radiusVerdict(sums(right - 1n), total)).toBe("TooSmall");
    }
  });

  test("no early money is radius 0; everyone at the boundary distance is included; a lone guess is the radius", () => {
    expect(R.rightGuessRadius([], 100n)).toBe(0n);
    expect(R.rightGuessRadius([{ guess: 90n, weighted: 0n }], 100n)).toBe(0n);
    // Two at distance 10 (one each side) and one at 50: ten per cent is reached at 10, with both included.
    const three = [
      { guess: 90n, weighted: 100n },
      { guess: 110n, weighted: 100n },
      { guess: 50n, weighted: 800n },
    ];
    expect(R.rightGuessRadius(three, 100n)).toBe(10n);
    expect(R.rightGuessRadius([{ guess: 7n, weighted: 5n }], 100n)).toBe(93n);
  });

  test("an entry's weighted stake: each join at its own time, the floor, at least 1, a late join left out", () => {
    const [opens, close] = [1_000_000n, 1_000_000n + 7n * 86_400n];
    const early = { amount: 10_000_000_000n, joinedAt: opens + 60n };
    const late = { amount: 10_000_000_000n, joinedAt: close - 3_600n };
    const w = (j: typeof early) => R.weightedAmount(j.amount, R.curveWeight(opens, close, j.joinedAt));
    expect(R.guessEntryWeighted([early], opens, close)).toBe(w(early));
    expect(R.guessEntryWeighted([early, late], opens, close)).toBe(w(early) + w(late));
    expect(w(late) < w(early)).toBe(true);
    // A join at or after the record's time is late and counts for nothing here (a guess records no event: info_at is 0).
    expect(R.guessEntryWeighted([early, late], opens, close, late.joinedAt)).toBe(w(early));
    expect(R.guessEntryWeighted([{ amount: 1n, joinedAt: close - 1n }], opens, close)).toBeGreaterThanOrEqual(1n);
  });

  test("the red team's case (RT-2): 100 day-0 guesses of US$20 and a US$223 guess at hour 143 of 144, the nearest, under rule (a): 11 winners", () => {
    // The program's own case (programs/brot-markets/tests/pot_guess_pass.rs, the weighted band): a 6-day pot, 100 day-0 guesses of US$20
    // one unit apart above the value and the bot exactly on it with US$223 at hour 143 (weight 631).
    const [opens, close] = [0n, 144n * 3_600n];
    const measured = 1_000n;
    const day0 = Array.from({ length: 100 }, (_, i) => ({
      guess: measured + 1n + BigInt(i),
      weighted: R.guessEntryWeighted([{ amount: 20_000_000n, joinedAt: 0n }], opens, close),
    }));
    const bot = {
      guess: measured,
      weighted: R.guessEntryWeighted([{ amount: 223_000_000n, joinedAt: 143n * 3_600n }], opens, close),
    };
    const entries = [bot, ...day0];
    const total = entries.reduce((a, e) => a + e.weighted, 0n);
    const radius = R.rightGuessRadius(entries, measured);
    const s = R.emptyGuessSums();
    for (const e of entries)
      R.addGuessJoin(
        s,
        { guess: e.guess, amount: e.weighted, turbo: 0n, weighted: e.weighted, weightedTurbo: 0n },
        measured,
        radius,
      );
    // The bot alone no longer fills the band: the interface pins 11 winners (the bot and the ten day-0 guesses nearest the value).
    const winners = entries.filter((e) => R.guessDistance(e.guess, measured) <= radius).length;
    expect(winners).toBe(11);
    expect(s.weightedWithin * 10_000n >= total * 1_000n).toBe(true);
    expect(R.radiusVerdict(s, total)).toBe("Confirmed");
  });
});
