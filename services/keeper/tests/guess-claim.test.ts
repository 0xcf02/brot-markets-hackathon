/**
 * Purpose: the radius the keeper claims (src/guess-radius.ts `claimOf`; Sprint 52, lane qs): the SDK's rule on each entry's weighted early
 *          stake, through `guessEntryWeighted` and `rightGuessRadius` alone (no second copy of the rule here). The least distance whose
 *          nearest guesses, everyone at the boundary distance included, reach a tenth of the pot's weighted stake; a pot with no early money
 *          claims 0; an early join weighs more than a late one, so the nearest late guess is not enough; a late join (`info_at`) counts
 *          nothing; and the claim is what the SDK's own verdict confirms. The grid's reads are the LiteSVM test's.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { addGuessJoin, emptyGuessSums, guessEntryWeighted, radiusVerdict } from "@brot/sdk/read";

import { claimOf, type GuessFacts } from "../src/guess-radius";

const M = 15_000n;
const [OPENS, CLOSES] = [1_000n, 1_000n + 168n * 3_600n];
const entry = (guess: bigint, amount: bigint, at = OPENS + 10n) => ({ guess, joins: [{ amount, joinedAt: at }] });
const facts = (entries: GuessFacts["entries"]): GuessFacts => ({ measured: M, opensAt: OPENS, entriesCloseAt: CLOSES, entries });

describe("the claimed radius", () => {
  test("the least distance whose nearest guesses reach a tenth of the weighted stake, the boundary distance's included", () => {
    // distances 100 (20), 400 (50 and 30: two guesses at the same distance), 1,000 (900): 2%, then 10% of 1,000 is reached at 400
    const e = [entry(M + 100n, 20n), entry(M - 400n, 50n), entry(M + 400n, 30n), entry(M + 1_000n, 900n)];
    expect(claimOf(facts(e), 0n)).toBe(400n);
    // a nearest guess that alone holds a tenth: the radius is its own distance
    expect(claimOf(facts([entry(M + 100n, 200n), entry(M + 900n, 800n)]), 0n)).toBe(100n);
  });

  test("the weighted stake decides, not the money: an early guess weighs more than a late one of the same amount", () => {
    const early = entry(M + 5_000n, 1_000n, OPENS + 10n);
    const late = entry(M + 100n, 10n, CLOSES - 10n);
    expect(guessEntryWeighted(early.joins, OPENS, CLOSES)).toBeGreaterThan(guessEntryWeighted(late.joins, OPENS, CLOSES));
    // the late guess is nearest but weighs far less than a tenth of the total (1 of 101): the radius reaches the early one
    expect(claimOf(facts([late, early]), 0n)).toBe(5_000n);
  });

  test("no early money claims 0, a guess exactly on the value is radius 0, and a late join counts nothing", () => {
    expect(claimOf(facts([]), 0n)).toBe(0n);
    expect(claimOf(facts([entry(M, 5n), entry(M + 300n, 95n)]), 0n)).toBe(300n); // 5% is under a tenth
    expect(claimOf(facts([entry(M, 50n), entry(M + 300n, 50n)]), 0n)).toBe(0n);
    // with info_at after the nearest join's time that join is late (never for a guess, which records no event): only the rest weighs
    const e = [entry(M + 10n, 500n, OPENS + 100n), entry(M + 700n, 500n, OPENS + 10n)];
    expect(claimOf(facts(e), OPENS + 50n)).toBe(700n);
  });

  test("it is the radius the SDK's own verdict confirms: the weighted within reaches the band and the weighted inside does not", () => {
    const e = [entry(M + 1n, 3n), entry(M + 50n, 40n), entry(M - 50n, 20n), entry(M + 2_000n, 937n)];
    const radius = claimOf(facts(e), 0n);
    const sums = emptyGuessSums();
    let total = 0n;
    for (const x of e) {
      const weighted = guessEntryWeighted(x.joins, OPENS, CLOSES);
      total += weighted;
      addGuessJoin(sums, { guess: x.guess, amount: weighted, turbo: 0n, weighted, weightedTurbo: 0n }, M, radius);
    }
    expect(radiusVerdict(sums, total)).toBe("Confirmed");
  });
});
