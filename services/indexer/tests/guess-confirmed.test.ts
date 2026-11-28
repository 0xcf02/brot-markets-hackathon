/**
 * Purpose: the confirmed radius of a guess pot's pair pass (services/indexer/src/guess-confirmed.ts; Sprint 53, coordinator H1): when the pass's SECOND radius
 *          confirms, the last count's `radius` still names the claim that failed, and the route and the ranking must serve the one the program confirmed. Pure,
 *          on the event's counts: (1) the claim, when the second radius is not confirmed or the pass carried none; (2) the second, when its own counts
 *          confirm; (3) books that do not add up are never a radius; (4) the program's order of judgement (the claim first, the second only when the
 *          claim did not confirm) is replayed on 20,000 seeded pots with random wallets, claims and medians, and the helper names the radius the program
 *          wrote to `radius_confirmed` every time one of the two confirmed, never the other.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { emptyGuessSums, radiusVerdict } from "@brot/sdk/read";

import { confirmedRadius } from "../src/guess-confirmed";

const last = (o: Partial<Parameters<typeof confirmedRadius>[0]> = {}) => ({ radius: 40n, radiusB: 25n, countTotal: 4, countWithinB: 0, countInsideB: 0, ...o });

describe("the confirmed radius of a pass's pair", () => {
  test("the claim when the second radius does not confirm, or the pass carried none", () => {
    expect(confirmedRadius(last({ countWithinB: 4, countInsideB: 3 }))).toBe(40n); // the second is too large
    expect(confirmedRadius(last({ countWithinB: 0, countInsideB: 0 }))).toBe(40n); // too small
    expect(confirmedRadius({ radius: 40n })).toBe(40n); // an event without the pair's fields
    expect(confirmedRadius(last({ radiusB: 0n, countTotal: 4 }))).toBe(40n); // no second radius: its counts are zero, never a confirmation
    expect(confirmedRadius(last({ countTotal: 0 }))).toBe(40n); // no counting wallet: nothing to find
  });

  test("the second when its own counts confirm: a tenth of the four counting wallets is one, two within and none inside", () => {
    expect(confirmedRadius(last({ countWithinB: 2, countInsideB: 0 }))).toBe(25n);
    expect(confirmedRadius(last({ radiusB: 0n, countWithinB: 1, countInsideB: 0 }))).toBe(0n); // a distance of 0 is a radius
  });

  test("books that do not add up (inside above within, within above the total) are the program's refusal, never a radius", () => {
    expect(confirmedRadius(last({ countWithinB: 1, countInsideB: 2 }))).toBe(40n);
    expect(confirmedRadius(last({ countWithinB: 9, countInsideB: 0 }))).toBe(40n);
  });

  test("the program's own order on 20,000 seeded pots: the claim first, the second only when the claim did not confirm", () => {
    let seed = 53;
    const next = (n: number) => ((seed = (seed * 48_271) % 2_147_483_647), seed % n);
    let [claimWon, secondWon, none] = [0, 0, 0];
    for (let i = 0; i < 20_000; i++) {
      const wallets = 1 + next(40);
      const distances = Array.from({ length: wallets }, () => BigInt(next(30)));
      const pick = () => BigInt(next(30));
      const [a, b] = [pick(), pick()];
      if (a === b) continue; // the program carries a second radius only when it is not the claim
      const counts = (r: bigint) => ({ ...emptyGuessSums(), countWithin: distances.filter((d) => d <= r).length, countInside: distances.filter((d) => d < r).length });
      const [first, second] = [radiusVerdict(counts(a), wallets), radiusVerdict(counts(b), wallets)];
      const program = first === "Confirmed" ? a : second === "Confirmed" ? b : null; // `conclude`: the claim, else the second, else the bracket moves
      // what the event shows after the pass: the claim, the second and the second's counts (the claim's slots may hold the second's after its win)
      const event = { radius: a, radiusB: b, countTotal: wallets, countWithinB: counts(b).countWithin, countInsideB: counts(b).countInside };
      if (program === null) none++;
      else {
        expect(confirmedRadius(event)).toBe(program);
        program === a ? claimWon++ : secondWon++;
      }
    }
    expect([claimWon > 500, secondWon > 100, none > 500]).toEqual([true, true, true]); // the walk visited all three
  });
});
