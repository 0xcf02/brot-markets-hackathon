/**
 * Purpose: the SDK's ONE claim (`rightGuessRadius`, rule CN) held to the binary on the pots the vectors and the random parity test do not aim at
 *          (Sprint 53's fix round, adopted from the red team's rt-parity; coordinator L2, red team L5 and L6): the FLOOR of two (one wallet at
 *          exactly the minimum, three dust wallets nearer; exactly two counting wallets), a stake of EXACTLY the minimum, a TOP-UP that crosses it
 *          (and one that lands on it, one that passes it, one that never reaches it), equal distances with a counting and a dust wallet, Turbo that
 *          would cross the minimum, the widest grid with the value outside it, one wallet and none, in SOL and in USDC. The claim is computed as a
 *          keeper would, from the chain's own entries and the pot's own minimum; the test counts that it SAW each of the three cases the random pots
 *          hit only by chance (a pot under the floor, a top-up crossing the minimum, a stake exactly at it) and fails if one did not occur. The
 *          last test is the binary's own refusal of a tally with no join in the FIRST pass (RecountNotAllowed, JoinAccountsMismatch), which the
 *          summary no longer trusts (red team L4; Sprint 54 named the errors the program gives). Needs the SBF build. Filter: `bun test tests/ -t "the claim on the edge pots"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import {
  countAgainIx,
  entriesOfGuess,
  GRID,
  guessOpened,
  place,
  resolveGuess,
  tallyAll,
} from "../brot/questions-guess-kit";
import { joinPot, potConfirmIx } from "../brot/questions-pot-flow";
import { E8, readPot, readPotEntry } from "../brot/questions-pot-kit";
import { expectOk, fundedWallet, send } from "../brot/setup";
import { usdcBaker } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

/** What the edge pots met, counted from the chain's own entries: each must occur or the test says so. */
const saw = { underFloor: 0, topUpCrossing: 0, exactlyAtMinimum: 0 };

type Plan = { guess: bigint; joins: bigint[]; turbo?: bigint }[];
const BIG = { min: 90n * E8, max: 90n * E8 + 1_048_575n, step: 1n };

/** Opens a guess pot, places the plan, claims the SDK's radius from the chain's own entries, tallies once, and reports both sides. */
async function run(
  name: string,
  usdc: boolean,
  grid: typeof GRID,
  measured: bigint,
  plan: (min: bigint, entry: bigint) => Plan,
) {
  const { w, at } = await guessOpened(usdc, grid);
  const pot0 = readPot(w, at.pot);
  const [countMin, entry] = [pot0.guess_count_min as bigint, pot0.min_entry_lamports as bigint];
  const rows = plan(countMin, entry);
  const bakers = [];
  for (const row of rows) {
    const b = usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
    for (const [k, amount] of row.joins.entries()) {
      const sent =
        row.turbo !== undefined && k === 0
          ? await joinPot(w, b, at, 0, amount, { guess: row.guess, turbo: row.turbo })
          : await place(w, b, at, row.guess, amount);
      expectOk(sent);
    }
    bakers.push(b);
  }
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((b) => b.address),
  );
  // The keeper's read: each entry's guess and total stake from the chain, the pot's own minimum.
  const before = readPot(w, at.pot);
  const stakes = entries.map((e) => {
    const stored = readPotEntry(w, e.entry);
    return { guess: stored.guess as bigint, amount: stored.amount as bigint };
  });
  const counting = R.guessCounting(stakes, countMin);
  const claim = R.rightGuessRadius(stakes, measured, countMin);
  expectOk(await resolveGuess(w, at, measured, claim));
  const resolved = readPot(w, at.pot);
  if (rows.length > 0) {
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    await tallyAll(w, at, entries);
  }
  const pot = readPot(w, at.pot);
  const flagOf = (pot.guess_flags as number) & 4 ? 8 : 4;
  const within = entries.map((e) => ((readPotEntry(w, e.entry).flags as number) & flagOf ? 1 : 0));
  if ((resolved.guess_flags as number) & 1 && stakes.length > 1) saw.underFloor++;
  if (stakes.some((s) => s.amount === countMin)) saw.exactlyAtMinimum++;
  if (
    rows.some((row, k) => row.joins.length > 1 && row.joins.every((j) => j < countMin) && stakes[k]!.amount >= countMin)
  )
    saw.topUpCrossing++;
  const got = {
    name,
    usdc,
    countMin,
    joinTimeTotal: before.guess_count_total,
    sdkCounting: counting.filter(Boolean).length,
    chainTotal: resolved.guess_count_total,
    allCount: (resolved.guess_flags as number) & 1,
    sdkAll: stakes.filter((s) => s.amount >= countMin).length < 2 ? 1 : 0,
    claim,
    state: pot.guess_state,
    pass: pot.guess.pass,
    confirmed: pot.guess.radius_confirmed,
    countWithin: pot.guess_count_within,
    countInside: pot.guess_count_inside,
    within,
    amounts: stakes.map((s) => s.amount),
  };
  return got;
}

const holds = (g: Awaited<ReturnType<typeof run>>, entries: number) => {
  expect(g.sdkCounting).toBe(g.chainTotal as number);
  expect(g.allCount).toBe(g.sdkAll);
  if (entries === 0) return;
  expect([g.state, g.pass, g.confirmed]).toEqual([3, 1, g.claim]);
};

const M = 99n * E8 + E8 / 2n; // US$99.50 on the 101-point grid

for (const usdc of [false, true]) {
  const unit = usdc ? "USDC" : "SOL";
  describe(`the claim on the edge pots, ${unit}`, () => {
    test("the floor: ONE wallet at exactly the minimum, far away, and three dust wallets nearer: every wallet counts", async () => {
      const g = await run(`1 ${unit}`, usdc, GRID, M, (min, entry) => [
        { guess: 140n * E8, joins: [min] },
        { guess: 100n * E8, joins: [entry] },
        { guess: 97n * E8, joins: [entry * 9n] },
        { guess: 105n * E8, joins: [min - 1n] },
      ]);
      holds(g, 4);
      expect([g.joinTimeTotal, g.chainTotal, g.allCount]).toEqual([1, 4, 1]);
      // A tenth of four wallets is one: the nearest dust wallet alone.
      expect(g.within).toEqual([0, 1, 0, 0]);
    }, 300_000);

    test("exactly TWO wallets reach the minimum (no floor), five dust wallets lie nearer: the dust inside wins without counting", async () => {
      const g = await run(`P2 ${unit}`, usdc, GRID, M, (min, entry) => [
        { guess: 110n * E8, joins: [min] },
        { guess: 80n * E8, joins: [min + 1n] },
        { guess: 100n * E8, joins: [entry] },
        { guess: 99n * E8, joins: [entry] },
        { guess: 101n * E8, joins: [min - 1n] },
        { guess: 98n * E8, joins: [entry * 2n] },
        { guess: 120n * E8, joins: [entry] },
      ]);
      holds(g, 7);
      expect([g.joinTimeTotal, g.chainTotal, g.allCount]).toEqual([2, 2, 0]);
      // The radius is the nearer counting wallet's distance (10.5): the four dust wallets inside it win, the one at 120 does not.
      expect(g.confirmed).toBe(10n * E8 + E8 / 2n);
      expect(g.within).toEqual([1, 0, 1, 1, 1, 1, 0]);
    }, 300_000);

    test("a top-up crossing the minimum, landing exactly on it, passing it, and never reaching it", async () => {
      const g = await run(`P3 ${unit}`, usdc, GRID, M, (min, entry) => [
        { guess: 130n * E8, joins: [min - entry, entry] }, // lands exactly on the minimum at the second join
        { guess: 70n * E8, joins: [min - entry, min - entry] }, // passes it
        { guess: 60n * E8, joins: [entry, entry, entry] }, // never reaches it
        { guess: 100n * E8, joins: [min - entry] }, // one below, nearest of all
        { guess: 75n * E8, joins: [min / 2n, min / 2n, min] }, // counted once, at its second join
      ]);
      holds(g, 5);
      expect([g.joinTimeTotal, g.chainTotal, g.allCount]).toEqual([3, 3, 0]);
    }, 300_000);

    test("equal distances on both sides of the value: a counting wallet and a dust wallet tie at the edge, and both are within", async () => {
      const g = await run(`P4 ${unit}`, usdc, GRID, 100n * E8, (min, entry) => [
        { guess: 97n * E8, joins: [min] },
        { guess: 103n * E8, joins: [entry] },
        { guess: 90n * E8, joins: [min] },
        { guess: 110n * E8, joins: [min] },
        { guess: 100n * E8 + 3n * E8 + 0n, joins: [entry] },
      ]);
      holds(g, 5);
      expect(g.confirmed).toBe(3n * E8);
      expect(g.within).toEqual([1, 1, 0, 0, 1]);
    }, 300_000);

    test("Turbo is not stake: a wallet whose amount is under the minimum and whose amount plus Turbo is over it does not count", async () => {
      const g = await run(`P5 ${unit}`, usdc, GRID, M, (min, entry) => [
        { guess: 100n * E8, joins: [min - entry], turbo: min },
        { guess: 120n * E8, joins: [min] },
        { guess: 80n * E8, joins: [min] },
      ]);
      holds(g, 3);
      expect([g.joinTimeTotal, g.chainTotal]).toEqual([2, 2]);
    }, 300_000);

    test("the widest grid (2^20 points), the value far BELOW it and far ABOVE it: one run of distances, no point on the other side", async () => {
      for (const [k, measured] of [BIG.min - 77n * E8, BIG.max + 5n * E8 + 3n].entries()) {
        const g = await run(`P6.${k} ${unit}`, usdc, BIG, measured, (min, entry) => [
          { guess: BIG.min, joins: [min] },
          { guess: BIG.max, joins: [min] },
          { guess: BIG.min + 524_288n, joins: [entry] },
          { guess: BIG.min + 1n, joins: [min] },
          { guess: BIG.max - 1n, joins: [min * 3n] },
        ]);
        holds(g, 5);
      }
    }, 300_000);

    test("one wallet alone, and a pot with no entry", async () => {
      const one = await run(`P7a ${unit}`, usdc, GRID, M, (_, entry) => [{ guess: 150n * E8, joins: [entry] }]);
      holds(one, 1);
      expect([one.chainTotal, one.allCount, one.confirmed]).toEqual([1, 1, 50n * E8 + E8 / 2n]);
      const none = await run(`P7b ${unit}`, usdc, GRID, M, () => []);
      holds(none, 0);
      expect([none.claim, none.chainTotal]).toEqual([0n, 0]);
    }, 300_000);
  });
}

describe("the claim on the edge pots: a join-less tally in the FIRST pass", () => {
  test("pass 1 running, in review, final, no void: the program refuses a tally with no join for an entry counted (6363) and one not yet tallied (6133), and so does the summary", async () => {
    const { w, at } = await guessOpened(false);
    const pot0 = readPot(w, at.pot);
    const min = pot0.guess_count_min as bigint;
    const bakers = [await fundedWallet(w, 100n), await fundedWallet(w, 100n), await fundedWallet(w, 100n)];
    const guesses = [100n * E8, 110n * E8, 130n * E8];
    for (const [i, b] of bakers.entries()) expectOk(await place(w, b, at, guesses[i]!, min));
    const stakes = guesses.map((guess) => ({ guess, amount: min }));
    expectOk(await resolveGuess(w, at, M, R.rightGuessRadius(stakes, M, min)));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const entries = await entriesOfGuess(
      w,
      at,
      bakers.map((b) => b.address),
    );
    // Only the FARTHEST entry is tallied, so the first pass is still running (its verdict needs every entry).
    await tallyAll(w, at, [entries[2]!]);
    const chain = R.decodePot(raw(w, at.pot)!);
    for (const [k, code] of [
      [2, 6363], // an entry already counted in this pass: RecountNotAllowed
      [0, 6133], // an entry whose joins are not tallied yet: JoinAccountsMismatch
    ] as const) {
      const ix = await T.buildPotTally({
        pot: at.pot,
        baker: bakers[k]!.address,
        answer: 0,
        from: 0,
        to: 0,
        recount: true,
      });
      const said = T.summarizeInstructions([ix], {
        context: { cluster: "devnet", pots: new Map([[at.pot as string, chain]]) },
      }).items[0]!;
      const sent = await send(w, [await countAgainIx(at, entries[k]!.entry, bakers[k]!.address)]);
      expect([said.trusted, sent.ok, sent.ok ? 0 : sent.code]).toEqual([false, false, code]);
      expect(said.text).toContain("second radius pass");
      // Sprint 54 (the Sprint 53 delta red team's L4): the reason names the errors the program gives, not EntryAlreadyTallied.
      expect(said.text).toContain("(RecountNotAllowed or JoinAccountsMismatch)");
      expect(said.text).not.toContain("EntryAlreadyTallied or");
    }
  }, 300_000);
});

describe("the claim on the edge pots: what they met", () => {
  test("the three cases the random pots hit only by chance each occurred (a pot under the floor, a top-up crossing the minimum, a stake exactly at it)", () => {
    expect(saw.underFloor).toBeGreaterThan(0);
    expect(saw.topUpCrossing).toBeGreaterThan(0);
    expect(saw.exactlyAtMinimum).toBeGreaterThan(0);
  });
});
