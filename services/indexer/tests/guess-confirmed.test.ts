/**
 * Purpose: the confirmed radius of a guess pot's pair pass (services/indexer/src/guess-confirmed.ts; Sprint 53, coordinator H1): when the pass's SECOND radius
 *          confirms, the last count's `radius` still names the claim that failed, and the route and the ranking must serve the one the program confirmed. Pure,
 *          on the event's counts: (1) the claim, when the second radius is not confirmed or the pass carried none; (2) the second, when its own counts
 *          confirm; (3) books that do not add up are never a radius; (4) the program's order of judgement (the claim first, the second only when the
 *          claim did not confirm) is replayed on 20,000 seeded pots with random wallets, claims and medians, and the helper names the radius the program
 *          wrote to `radius_confirmed` every time one of the two confirmed, never the other.
 *          Sprint 54 (Sprint 53's delta red team L2): the pot's confirmed radius is served only from a pass that itself CONFIRMED. The confirming pass's last tally
 *          carries the confirming radius's counts in `countWithin`, `countInside` and `countTotal` (the program copies B's over A's when B wins), so with that pass's
 *          tallies absent from the store the whole pass before it, which FAILED, is no radius, no winner and no point.
 * Version: 0.2.0
 * Sprint:  53 (lane qs); 54
 */
import { describe, expect, test } from "bun:test";
import { emptyGuessSums, radiusVerdict } from "@brot/sdk/read";

import { confirmedOf, confirmedRadius } from "../src/guess-confirmed";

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

describe("the confirmed radius of a pot, from its counting tallies (the fix round: the last by seq, its pass whole)", () => {
  // a pot of 3 entries: pass 1 (claim 40, none confirms), pass 2 (claim 40; the second radius 25 confirms on the last page, whose A counts are B's)
  const page = (seq: bigint, pass: number, o: Record<string, unknown> = {}) => ({ seq, pass, radius: 40n, entriesTallied: 1, radiusB: 25n, countTotal: 4, countWithin: 0, countInside: 0, countWithinB: 0, countInsideB: 0, ...o });
  const early = (p: number, base: bigint) => [page(base, p), page(base + 1n, p), page(base + 2n, p)];
  // the program copies B's sums over A's when B wins, and the event is read after that: A's slots hold the confirming radius's counts
  const confirming = [page(13n, 2, { countWithin: 2, countWithinB: 2 }), page(14n, 2, { countWithin: 2, countWithinB: 2 }), page(15n, 2, { countWithin: 2, countWithinB: 2 })];

  test("the last tally by `seq`, whatever order the store gives them in; a duplicate event changes nothing", () => {
    const all = [...early(1, 10n), ...confirming];
    expect(confirmedOf(all, 3)).toBe(25n);
    expect(confirmedOf([...all].reverse(), 3)).toBe(25n);
    expect(confirmedOf([...all, confirming[2]!], 3)).toBe(25n);
  });

  test("a mid-pass tally says nothing: read from an earlier page of the same pass a confirming second radius reads as the failed claim", () => {
    const [first, , last] = confirming;
    expect(confirmedRadius({ ...first!, countWithinB: 0 })).toBe(40n); // an earlier page's partial counts: the claim (red team L5: 40 for 25)
    expect(confirmedOf([first!, ...early(1, 10n)], 3)).toBeNull(); // and the pass is not whole without its last page
    expect(confirmedOf([...early(1, 10n), ...confirming], 3)).toBe(confirmedRadius(last!));
  });

  test("a pass that is not whole (an event skipped, parked or not yet seen) is no confirmed radius; no counting pass is none", () => {
    expect(confirmedOf([...early(1, 10n), confirming[0]!, confirming[2]!], 3)).toBeNull(); // two of three pages
    expect(confirmedOf([], 3)).toBeNull();
    expect(confirmedOf([page(1n, 0)], 3)).toBeNull(); // pass 0 is a refund's rent tally
    // the program's other branch: the claim confirms (its own counts reach the band: two of four within, none inside) and the second does not
    const claim = [page(1n, 1, { countWithin: 2 }), page(2n, 1, { countWithin: 2 }), page(3n, 1, { countWithin: 2 })];
    expect(confirmedOf(claim, 3)).toBe(40n);
  });

  test("L2: a whole pass that FAILED is no confirmed radius, whichever of the claim and the second the event names (the confirming pass absent from the store)", () => {
    expect(confirmedOf(early(1, 10n), 3)).toBeNull(); // pass 1 whole and failed: its claim 40 was served before, and scored
    expect(confirmedRadius(page(1n, 1))).toBe(40n); // the radius helper alone still names the claim: only the pass's verdict says it confirmed
    const tooLarge = [page(1n, 1, { countWithin: 4, countInside: 3 }), page(2n, 1, { countWithin: 4, countInside: 3 }), page(3n, 1, { countWithin: 4, countInside: 3 })];
    expect(confirmedOf(tooLarge, 3)).toBeNull(); // the band's far side: the inside already reaches a tenth
    const books = [page(1n, 1, { countWithin: 1, countInside: 2 }), page(2n, 1, { countWithin: 1, countInside: 2 }), page(3n, 1, { countWithin: 1, countInside: 2 })];
    expect(confirmedOf(books, 3)).toBeNull(); // inside above within: books that do not add up
    expect(confirmedOf([page(1n, 1, { countTotal: 0, countWithin: 0 }), page(2n, 1, { countTotal: 0 }), page(3n, 1, { countTotal: 0 })], 3)).toBeNull();
    // the red team's P5: the program paid, the store lacks the confirming pass, and the failed pass before it is whole
    const withoutConfirming = [...early(1, 10n)];
    expect(confirmedOf(withoutConfirming, 3)).toBeNull();
    expect(confirmedOf([...withoutConfirming, ...confirming], 3)).toBe(25n); // the confirming pass present: the second radius
  });

  test("an event of an older indexer's shape (no counts at all) is no confirmed pass", () => {
    const bare = (seq: bigint) => ({ seq, pass: 1, radius: 40n, entriesTallied: 1 });
    expect(confirmedOf([bare(1n), bare(2n), bare(3n)], 3)).toBeNull();
  });
});
