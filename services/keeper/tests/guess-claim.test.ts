/**
 * Purpose: the radius the keeper claims (src/guess-radius.ts `claimOf`; Sprint 52, lane qs; Sprint 53, rule CN): the SDK's one function
 *          (`rightGuessRadius`) on each wallet's guess and total stake (`PotEntry.amount`) and the pot's counting minimum, with no copy of the rule
 *          in the keeper. The least distance whose nearest COUNTING wallets, everyone at the boundary distance included, reach a tenth of the
 *          counting wallets (`ceil(total / 10)`); a wallet below the minimum counts for nothing however near it is (it still wins inside the
 *          radius); with fewer than two counting wallets every wallet counts; a pot with no entry claims 0; only the entry's total stake and
 *          guess weigh (the keeper reads no join: `pot_tally` closes them); and the claim is what the SDK's own verdict confirms.
 * Version: 0.2.0 (Sprint 53: wallets, not weighted stake; 0.1.0)
 * Sprint:  52 (lane qs); 53
 */
import { describe, expect, test } from "bun:test";
import { addGuessJoin, emptyGuessSums, guessCounting, radiusVerdict } from "@brot/sdk/read";

import { claimOf, type GuessFacts } from "../src/guess-radius";

const M = 15_000n;
const MIN = 10n; // the pot's counting minimum (ten times its minimum entry)
const entry = (guess: bigint, amount: bigint) => ({ guess, amount });
const facts = (entries: GuessFacts["entries"]): GuessFacts => ({ measured: M, countMin: MIN, entries });
/** `n` wallets that count (a stake of the minimum), the nearest at distances `d`, the rest far out. */
const crowd = (near: bigint[], n: number) => [
  ...near.map((d, i) => entry(i % 2 === 0 ? M + d : M - d, MIN)),
  ...Array.from({ length: n - near.length }, (_, i) => entry(M + 100_000n + BigInt(i), MIN)),
];

describe("the claimed radius", () => {
  test("the least distance whose nearest wallets reach a tenth of the counting wallets, the boundary distance's included", () => {
    // 11 counting wallets: a tenth is 2. Distances 100, 400, 400 (two guesses at the same distance), then far: within 100 is 1, within 400 is 3
    expect(claimOf(facts(crowd([100n, 400n, 400n], 11)))).toBe(400n);
    // 10 counting wallets: a tenth is 1, so the nearest wallet alone is the band: the radius is its own distance
    expect(claimOf(facts(crowd([100n, 900n], 10)))).toBe(100n);
    // a tie at the nearest distance: both are within the radius, the band reaches 2 of 11 only with both of them
    expect(claimOf(facts(crowd([300n, 300n], 11)))).toBe(300n);
  });

  test("the stake decides who counts, not the distance: a wallet below the minimum is never the band, however near it is", () => {
    const dust = entry(M + 100n, MIN - 1n); // nearest of all, one unit under the minimum
    const many = crowd([5_000n, 6_000n], 9); // 9 counting wallets: a tenth is 1 (10 with the next one)
    expect(claimOf(facts([dust, ...many]))).toBe(5_000n); // the nearest COUNTING wallet is the band
    expect(claimOf(facts([entry(M + 100n, MIN), ...many]))).toBe(100n); // a stake of exactly the minimum counts (10 wallets: a tenth is 1)
    // fewer than two counting wallets: every wallet counts (the floor), so the nearest wallet of all is the band
    expect(claimOf(facts([dust, entry(M + 9_000n, MIN), entry(M - 9_000n, 1n)]))).toBe(100n);
    expect(claimOf(facts([dust, entry(M + 9_000n, 1n)]))).toBe(100n);
  });

  test("no entry claims 0, and a wallet exactly on the value is radius 0", () => {
    expect(claimOf(facts([]))).toBe(0n);
    expect(claimOf(facts([entry(M, MIN), ...crowd([300n], 9)]))).toBe(0n); // 10 counting wallets: the nearest, on the value, is the band
  });

  test("it is the radius the SDK's own verdict confirms: the counting wallets within reach a tenth and those inside do not", () => {
    const e = [entry(M + 1n, MIN), entry(M + 50n, MIN * 4n), entry(M - 50n, 3n), entry(M + 2_000n, MIN), ...crowd([], 17)];
    const radius = claimOf(facts(e));
    const counts = guessCounting(e.map((x) => ({ guess: x.guess, amount: x.amount })), MIN);
    const sums = emptyGuessSums();
    e.forEach((x, i) =>
      addGuessJoin(sums, { guess: x.guess, amount: x.amount, turbo: 0n, weighted: x.amount, weightedTurbo: 0n, counts: counts[i]! }, M, radius),
    );
    expect(radiusVerdict(sums, counts.filter(Boolean).length)).toBe("Confirmed");
  });
});
