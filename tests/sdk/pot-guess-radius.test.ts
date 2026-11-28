/**
 * Purpose: the guess pot's right radius in the SDK (Sprint 53, rule CN: the band counts WALLETS; the function the keeper claims in `cake_resolve` and in
 *          every `pot_guess_recount`): `rightGuessRadius` is the least distance whose counting wallets (total stake at least the pot's minimum;
 *          every wallet when fewer than two reached it) reach a tenth of the counting wallets, everyone at the boundary distance included,
 *          against an independent sort on random entries; `radiusVerdict` Confirmed there and TooSmall one distance nearer; no entry is radius 0;
 *          the floor and the minimum; the sprayer (a bot that arrives last and nearest, among a hundred) wins eleven wallets with it, not
 *          the pot; `guessEntryWeighted` weighs each join at its own time (the floor, at least 1) and leaves a late one out. Needs no binary.
 *          Filter: `bun test tests/ -t "the guess pot's right radius"`.
 * Version: 0.2.0 (Sprint 53: rule CN; 0.1.0, Sprint 52, rule (a))
 * Sprint:  52 (lane qw); 53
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

/** The sort rule CN is (the program's own test oracle, tests/brot/questions-guess-kit.ts `sortedRadius`, written again here): nearest first, a whole distance at a time. */
function bySort(entries: readonly R.GuessStake[], measured: bigint, countMin: bigint): bigint {
  const reached = entries.filter((e) => e.amount >= countMin).length;
  const rows = entries
    .map((e) => ({
      d: R.guessDistance(e.guess, measured),
      c: reached < 2 || e.amount >= countMin ? 1n : 0n,
    }))
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const total = rows.reduce((a, r) => a + r.c, 0n);
  if (total === 0n) return 0n;
  let within = 0n;
  for (const [i, r] of rows.entries()) {
    within += r.c;
    if ((rows[i + 1]?.d ?? -1n) !== r.d && within * 10_000n >= total * 1_000n) return r.d;
  }
  throw new Error("no radius");
}

/** The pass at `radius` as the program runs it (each entry one wallet, counting as `guessCounting` says), and its verdict. */
function verdictAt(entries: readonly R.GuessStake[], measured: bigint, countMin: bigint, radius: bigint) {
  const counts = R.guessCounting(entries, countMin);
  const s = R.emptyGuessSums();
  entries.forEach((e, i) =>
    R.addGuessJoin(
      s,
      { guess: e.guess, amount: e.amount, turbo: 0n, weighted: e.amount, weightedTurbo: 0n, counts: counts[i]! },
      measured,
      radius,
    ),
  );
  return { sums: s, verdict: R.radiusVerdict(s, counts.filter(Boolean).length) };
}

describe("the guess pot's right radius", () => {
  test("the least distance whose counting wallets reach the share, against a sort, on random pots", () => {
    const next = lcg(5301);
    for (let pot = 0; pot < 600; pot++) {
      const measured = BigInt(next(2_000) + 100);
      const countMin = BigInt(next(300) + 1);
      const entries = Array.from({ length: next(40) }, () => ({
        guess: BigInt(next(2_000)),
        amount: BigInt(next(600)),
      }));
      const right = R.rightGuessRadius(entries, measured, countMin);
      expect(right).toBe(bySort(entries, measured, countMin));
      if (entries.length === 0) continue;
      // The verdict at the radius is Confirmed; one distance nearer (when there is one) is too small.
      expect(verdictAt(entries, measured, countMin, right).verdict).toBe("Confirmed");
      if (right > 0n) expect(verdictAt(entries, measured, countMin, right - 1n).verdict).toBe("TooSmall");
    }
  });

  test("who counts: a stake at the minimum counts; with fewer than two such wallets every wallet counts", () => {
    const e = (amount: bigint) => ({ guess: 0n, amount });
    expect(R.guessCounting([e(10n), e(9n), e(11n)], 10n)).toEqual([true, false, true]);
    expect(R.guessCounting([e(10n), e(9n), e(8n)], 10n)).toEqual([true, true, true]);
    expect(R.guessCounting([e(1n), e(2n)], 10n)).toEqual([true, true]);
    expect(R.guessCounting([], 10n)).toEqual([]);
    expect(R.guessCountMinOf(1_000_000n)).toBe(10_000_000n);
  });

  test("no entry is radius 0; everyone at the boundary distance is included; a lone guess is the radius", () => {
    expect(R.rightGuessRadius([], 100n, 0n)).toBe(0n);
    // Two at distance 10 (one each side) and one at 50: a tenth of three wallets is one, reached at 10 with both included.
    const three = [
      { guess: 90n, amount: 100n },
      { guess: 110n, amount: 100n },
      { guess: 50n, amount: 800n },
    ];
    expect(R.rightGuessRadius(three, 100n, 10n)).toBe(10n);
    expect(R.rightGuessRadius([{ guess: 7n, amount: 5n }], 100n, 10n)).toBe(93n);
    // Money that does not reach the minimum counts for nothing when two others do: the near wallet below it does not move the radius.
    const dust = [
      { guess: 100n, amount: 1n },
      ...Array.from({ length: 20 }, (_, i) => ({ guess: 101n + BigInt(i), amount: 50n })),
    ];
    expect(R.rightGuessRadius(dust, 100n, 10n)).toBe(2n);
    expect(verdictAt(dust, 100n, 10n, 1n).verdict).toBe("TooSmall");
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

  test("the sprayer (the red team's case): a bot that comes last and nearest among a hundred wins eleven wallets, not the pot", () => {
    // 100 wallets of US$20 one unit apart above the value and the bot exactly on it with US$223 (the weights no longer decide the band).
    const measured = 1_000n;
    const crowd = Array.from({ length: 100 }, (_, i) => ({ guess: measured + 1n + BigInt(i), amount: 20_000_000n }));
    const entries = [{ guess: measured, amount: 223_000_000n }, ...crowd];
    const radius = R.rightGuessRadius(entries, measured, 10_000_000n);
    const winners = entries.filter((e) => R.guessDistance(e.guess, measured) <= radius).length;
    expect([radius, winners]).toEqual([10n, 11]);
    expect(verdictAt(entries, measured, 10_000_000n, radius).verdict).toBe("Confirmed");
  });
});
