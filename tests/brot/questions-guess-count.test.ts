/**
 * Purpose: the guess's count band (rule CN, QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2; Sprint 53, lane qp, ORCH decision D2)
 *          and its pair pass, through the binary in LiteSVM, in SOL and in USDC: (1) who counts: the pot's minimum is
 *          `GUESS_COUNT_MIN_MULTIPLE` times its minimum entry, written at the opening; money below it counts for nothing, the
 *          join that takes a wallet's total stake to it counts it once (a top-up as a first join), and a stake of exactly the
 *          minimum counts; (2) the floor: with fewer than two counting wallets every wallet counts; (3) the band is the nearest
 *          COUNTING wallets, a tenth of them, and a wallet below the minimum inside the radius wins without having counted;
 *          (4) the pair pass: a claim that is wrong is recounted beside the program's median and a right claim at any later pass
 *          ends it, a hostile one (next to the bracket's edge) never costs more than floor(log2(distances)) + 1 passes in all.
 *          Needs the SBF build. Filter: `bun test tests/ -t "guess count band"`.
 * Version: 0.1.0
 * Sprint:  53 (the count band)
 */
import { describe, expect, test } from "bun:test";

import {
  entriesOfGuess,
  guessOpened,
  place,
  resolveGuess,
  sortedRadius,
  tallyAll,
  untilConfirmed,
} from "./questions-guess-kit";
import { potConfirmIx } from "./questions-pot-flow";
import { E8, readPot } from "./questions-pot-kit";
import { expectOk, fundedWallet, send } from "./setup";
import { usdcBaker } from "./usdc-support";

const MEASURED = 99n * E8 + E8 / 2n; // US$99.50: the grid's distances are 0.5, 1.5, ... , 50.5 (51 of them)
const DISTANCES = 51;
const FLAG_ALL_COUNT = 1;
const FLAG_PAIR = 2;

async function world(usdc: boolean) {
  const { w, at } = await guessOpened(usdc);
  const pot = readPot(w, at.pot);
  const min = pot.guess_count_min as bigint;
  const baker = async () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  return { w, at, min, entry: pot.min_entry_lamports as bigint, baker };
}

for (const usdc of [false, true]) {
  const name = usdc ? "USDC" : "SOL";
  describe(`guess count band, ${name}`, () => {
    test("the minimum is ten times the pot's minimum entry, written at the opening; the join that reaches it counts a wallet once", async () => {
      const { w, at, min, entry, baker } = await world(usdc);
      expect(min).toBe(10n * entry);
      const [a, b, c] = [await baker(), await baker(), await baker()];
      const total = () => readPot(w, at.pot).guess_count_total as number;
      expect(total()).toBe(0);
      // A stake one minimum entry below the pot's minimum counts for nothing; the top-up that reaches it counts the wallet, and no more joins count it again.
      expectOk(await place(w, a, at, 100n * E8, min - entry));
      expect(total()).toBe(0);
      expectOk(await place(w, a, at, 100n * E8, entry));
      expect(total()).toBe(1);
      expectOk(await place(w, a, at, 100n * E8, min));
      expect(total()).toBe(1);
      // A first join of exactly the minimum counts; two small joins that add up to it count at the second.
      expectOk(await place(w, b, at, 98n * E8, min));
      expect(total()).toBe(2);
      expectOk(await place(w, c, at, 97n * E8, min / 2n));
      expect(total()).toBe(2);
      expectOk(await place(w, c, at, 97n * E8, min - min / 2n));
      expect(total()).toBe(3);
      const pot = readPot(w, at.pot);
      expect([pot.entry_count, pot.guess_flags, pot.guess_count_within]).toEqual([3, 0, 0]);
    });

    test("with fewer than two counting wallets every wallet counts, and cake_resolve says so", async () => {
      const { w, at, min, baker } = await world(usdc);
      const bakers = [await baker(), await baker(), await baker()];
      expectOk(await place(w, bakers[0]!, at, 100n * E8, min));
      expectOk(await place(w, bakers[1]!, at, 98n * E8, min / 2n));
      expectOk(await place(w, bakers[2]!, at, 97n * E8, min / 2n));
      expect(readPot(w, at.pot).guess_count_total).toBe(1);
      expectOk(await resolveGuess(w, at, MEASURED, E8 / 2n));
      const pot = readPot(w, at.pot);
      expect([pot.guess_count_total, (pot.guess_flags as number) & FLAG_ALL_COUNT]).toEqual([3, FLAG_ALL_COUNT]);
    });

    test("the band is a tenth of the counting wallets: a wallet below the minimum inside the radius wins and counts for nothing", async () => {
      const { w, at, min, baker } = await world(usdc);
      // Ten counting wallets at 98, 97, ... , 89 (distances 1.5 ... 10.5) and one below the minimum at 100 (distance 0.5).
      const crowd = [];
      for (let i = 0; i < 10; i++) {
        const b = await baker();
        expectOk(await place(w, b, at, (98n - BigInt(i)) * E8, min * BigInt(2 + i)));
        crowd.push(b);
      }
      const dust = await baker();
      expectOk(await place(w, dust, at, 100n * E8, min / 2n));
      const rows = [...crowd.map((_, i) => ({ guess: (98n - BigInt(i)) * E8 })), { guess: 100n * E8, counts: false }];
      // The sort: one counting wallet is a tenth of ten, so the radius is the nearest counting wallet's distance, 1.5, and the
      // dust wallet at 0.5 is inside it.
      expect(sortedRadius(rows, MEASURED)).toBe(E8 + E8 / 2n);
      expectOk(await resolveGuess(w, at, MEASURED, E8 + E8 / 2n));
      expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      const entries = await entriesOfGuess(
        w,
        at,
        [...crowd, dust].map((b) => b.address),
      );
      await tallyAll(w, at, entries);
      const pot = readPot(w, at.pot);
      expect([pot.guess_state, pot.guess.radius_confirmed, pot.guess_count_total]).toEqual([3, E8 + E8 / 2n, 10]);
      // Within the radius: the nearest counting wallet (US$98) and the dust wallet; V is both stakes.
      expect([pot.guess_count_within, pot.guess_count_inside]).toEqual([1, 0]);
      expect(pot.guess.stake_within).toBe(min * 2n + min / 2n);
    });

    test("the pair pass: a wrong claim is recounted beside the median, a right claim ends it at any pass, a hostile one never costs more than 6 passes", async () => {
      const { w, at, min, baker } = await world(usdc);
      const bakers = [];
      for (let i = 0; i < 12; i++) {
        const b = await baker();
        // Twelve counting wallets at 99 - 2i dollars: distances 0.5, 2.5, 4.5, ...
        expectOk(await place(w, b, at, (99n - 2n * BigInt(i)) * E8, min * BigInt(1 + (i % 3))));
        bakers.push(b);
      }
      const rows = bakers.map((_, i) => ({ guess: (99n - 2n * BigInt(i)) * E8 }));
      const right = sortedRadius(rows, MEASURED)!;
      // 12 counting wallets: a tenth is two wallets, the radius the second nearest, 2.5.
      expect(right).toBe(2n * E8 + E8 / 2n);
      // The first claim is the farthest distance (a candidate, wrong): the pass carries it beside the median.
      expectOk(await resolveGuess(w, at, MEASURED, 50n * E8 + E8 / 2n));
      const pot0 = readPot(w, at.pot);
      expect((pot0.guess_flags as number) & FLAG_PAIR).toBe(FLAG_PAIR);
      expect(pot0.guess_radius).toBe(50n * E8 + E8 / 2n);
      expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      const entries = await entriesOfGuess(
        w,
        at,
        bakers.map((b) => b.address),
      );
      await tallyAll(w, at, entries);
      // Every later claim is the bracket's neighbour of the nearest distance, hostile; the passes stay within the bound.
      const passes = await untilConfirmed(w, at, entries, entries, () => E8 / 2n);
      expect(passes + 1 <= Math.floor(Math.log2(DISTANCES)) + 1).toBe(true);
      const pot = readPot(w, at.pot);
      expect([pot.guess_state, pot.guess.radius_confirmed]).toEqual([3, right]);
    });
  });
}

describe("guess count band, the right claim at a later pass", () => {
  test("the claim lands at the second pass and confirms it, whatever the first was", async () => {
    const { w, at, min, baker } = await world(false);
    const bakers = [];
    for (let i = 0; i < 12; i++) {
      const b = await baker();
      expectOk(await place(w, b, at, (99n - 2n * BigInt(i)) * E8, min));
      bakers.push(b);
    }
    const right = 2n * E8 + E8 / 2n;
    expectOk(await resolveGuess(w, at, MEASURED, 50n * E8 + E8 / 2n));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const entries = await entriesOfGuess(
      w,
      at,
      bakers.map((b) => b.address),
    );
    await tallyAll(w, at, entries);
    if (readPot(w, at.pot).guess_state === 3) throw new Error("the first pass should fail");
    expect(await untilConfirmed(w, at, entries, entries, () => right)).toBe(1);
    expect(readPot(w, at.pot).guess.radius_confirmed).toBe(right);
  });
});
