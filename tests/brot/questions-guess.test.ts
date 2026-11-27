/**
 * Purpose: F7 on a Pyth price, question 79 "guess SOL's close on a date" (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 7.2;
 *          Sprint 52), through the binary in LiteSVM, in SOL and in USDC: the opening (the feed's live account, the grid, its
 *          width), the join (one guess a wallet, `GuessOffGrid`, `GuessAlreadySet`, answer 0 only), and the pot taken
 *          from the joins to its close with the right claimed radius (one pass) and with wrong ones (too small, too large,
 *          far off, zero, the grid's whole width), the result and every unit equal in every case, the radius the sort's
 *          (rule (a), the band on weighted stake). Needs the SBF build. Filter: `bun test tests/ -t "guess pot"`.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { readCake } from "./questions-cake-read";
import {
  countAgainIx,
  guessOpened,
  GRID,
  entriesOfGuess,
  place,
  recountIx,
  resolveGuess,
  sortedRadius,
  toSnapshot,
} from "./questions-guess-kit";
import { cakeResolveIx } from "./questions-cake-flow";
import { joinPot, potConfirmIx, potContestIx, potDecideIx, potRereadIx } from "./questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { collectFeeIx, gone, potCloseIx, prizeIx, settleEntryIx, shareIx, total } from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

const MEASURED = 99n * E8 + E8 / 2n; // US$99.50: off the grid
/** Each wallet's guess (in whole US$) and its stake in units: the sort says the two guesses of US$100 are the band. */
const CROWD: [bigint, bigint][] = [
  [95n, 3n],
  [98n, 1n],
  [100n, 2n],
  [100n, 2n],
  [103n, 1n],
  [120n, 5n],
];
const RIGHT = E8 / 2n;

/** Opens, takes the crowd's guesses, resolves with `claim`, and takes the pot to its snapshot; returns it. */
async function toSnapshotWith(usdc: boolean, claim: bigint) {
  const { w, at } = await guessOpened(usdc);
  const unit = usdc ? 10n * USD : P.SOL;
  const bakers = [];
  for (const [g, u] of CROWD) {
    const b = usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
    expectOk(await place(w, b, at, g * E8, u * unit));
    bakers.push(b);
  }
  expectOk(await resolveGuess(w, at, MEASURED, claim));
  const entries = await entriesOfGuess(
    w,
    at,
    bakers.map((b) => b.address),
  );
  const passes = await toSnapshot(w, at, entries);
  return { w, at, bakers, entries, passes, unit };
}

describe("guess pot", () => {
  test("the opening reads the feed's own live account and takes a grid of at most 2^20 points", async () => {
    const { w, at } = await guessOpened(false);
    const cake = readCake(w, at.cake);
    expect([cake.format, cake.subject_count, cake.answer_count, cake.recorded]).toEqual([8, 1, 0, 0]);
    expect(cake.records[0].exponent).toBe(-8);
    expect(readPot(w, at.pot).answer_count).toBe(0);
    const none = (await guessOpened(false, GRID, { live: false })).at.sent;
    expect(none.ok === false && none.error.includes("NotEnoughAccountKeys")).toBe(true);
    for (const bad of [
      { min: GRID.max, max: GRID.min, step: E8 },
      { min: 0n, max: 100n * E8, step: 0n },
      { min: 0n, max: 100n * E8, step: 3n },
      { min: 1n, max: 1n + 1_048_576n * E8, step: E8 },
    ])
      expectError((await guessOpened(false, bad)).at.sent, "CakeContentInvalid");
    // 2^20 points exactly open: US$0.01 steps over US$10,485.75.
    expectOk((await guessOpened(false, { min: 0n, max: 1_048_575n * 1_000_000n, step: 1_000_000n })).at.sent);
  });

  test("a wallet places one guess on the grid; later joins add money to it; answer 0 only", async () => {
    const { w, at } = await guessOpened(false);
    const baker = await fundedWallet(w, 100n);
    for (const off of [GRID.min - E8, GRID.max + E8, GRID.min + E8 / 2n, 0n])
      expectError(await place(w, baker, at, off, P.SOL), "GuessOffGrid");
    expectOk(await place(w, baker, at, 100n * E8, P.SOL));
    expectError(await place(w, baker, at, 101n * E8, P.SOL), "GuessAlreadySet");
    expectOk(await place(w, baker, at, 100n * E8, 2n * P.SOL));
    expectError(await joinPot(w, baker, at, 1, P.SOL, { guess: 100n * E8 }), "AnswerOutOfRange");
    const [e] = await entriesOfGuess(w, at, [baker.address]);
    const { readPotEntry } = await import("./questions-pot-kit");
    const entry = readPotEntry(w, e!.entry);
    expect([entry.guess, entry.amount, entry.join_count]).toEqual([100n * E8, 3n * P.SOL, 2]);
    expect(readPot(w, at.pot).entry_count).toBe(1);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: the right claim confirms in one pass, a wrong one is recounted, every pot closes to the last unit with the same result`, async () => {
      const rows = CROWD.map(([g, u]) => ({ guess: g * E8, weighted: u }));
      expect(sortedRadius(rows, MEASURED)).toBe(RIGHT);
      let reference: unknown[] | null = null;
      for (const claim of [RIGHT, 0n, 1n, RIGHT - 1n, RIGHT + 1n, 10n ** 12n, 100n * E8, 3n * E8]) {
        const { w, at, bakers, entries, passes, unit } = await toSnapshotWith(usdc, claim);
        const pot = readPot(w, at.pot);
        expect([pot.guess_state, pot.guess.radius_confirmed]).toEqual([3, RIGHT]);
        expect(passes <= 7).toBe(true);
        if (claim === RIGHT) expect(passes).toBe(0);
        expect(readCake(w, at.cake).radius).toBe(claim);
        expect(readCake(w, at.cake).measured).toBe(MEASURED);
        // V is the money of the two guesses of US$100, L the rest of the early money.
        const s = pot.snapshot;
        expect([s.early_right, s.early_wrong, s.weighted_right]).toEqual([4n * unit, 10n * unit, 4n * unit]);
        const view = [pot.settle_mode, s.fee, s.share, s.distributable];
        reference ??= view;
        expect(view).toEqual(reference);
        // Every unit to a named payee: the wallets and the held accounts keep their total through the settlement.
        const wallets = [w.creator.address, ...bakers.map((b) => b.address)];
        const held = [at.pot, at.vault, at.cake, at.question, ...entries.map((e) => e.entry)];
        if (usdc) held.push(at.tokenVault);
        const mid = await total(w, wallets, held, usdc);
        const inVault = usdc ? tokenBalance(w, at.tokenVault) : 0n;
        for (const b of bakers) expectOk(await send(w, [await settleEntryIx(w, at, b.address, 0)]));
        expectOk(await send(w, [await collectFeeIx(w, at)]));
        if (!readPot(w, at.pot).creator_share_settled) expectOk(await send(w, [await shareIx(w, at, pot.creator)]));
        expectOk(await send(w, [await prizeIx(w, at, pot.creator)]));
        expectOk(await send(w, [await potCloseIx(w, at, w.creator.address)]));
        for (const a of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, a)).toBe(true);
        expect(await total(w, wallets, [], usdc)).toEqual({ sol: mid.sol, units: mid.units + inVault });
      }
    });
  }

  test("a recount before a failed pass is refused, and a call with no join for an entry not yet read is refused", async () => {
    const { w, at } = await guessOpened(false);
    expectError(await send(w, [recountIx(at)]), "RecountNotAllowed");
    const baker = await fundedWallet(w, 10n);
    expectOk(await place(w, baker, at, 100n * E8, P.SOL));
    expectOk(await resolveGuess(w, at, MEASURED, 5n));
    expectError(await send(w, [recountIx(at)]), "RecountNotAllowed");
    expect(readPot(w, at.pot).guess_state).toBe(1);
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const [e] = await entriesOfGuess(w, at, [baker.address]);
    expectError(await send(w, [await countAgainIx(at, e!.entry, e!.baker)]), "JoinAccountsMismatch");
  });

  test("a radius is claimed on a guess Cake only, and a recount belongs to a guess pot", async () => {
    const w = await potWorld({ formats: 0b1111 });
    const a = ask(w, { feeds: ["SOL"], format: PotFormat.Ranges, answerCount: 3, values: [60n * E8, 120n * E8] });
    const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
    expectOk(at.sent);
    expectOk(await joinPot(w, await fundedWallet(w, 10n), at, 0, P.SOL));
    expectError(await send(w, [cakeResolveIx(at.cake, at.pot, 5n)]), "BadInstructionData");
    expectError(await send(w, [recountIx(at)]), "RecountNotAllowed");
  });

  test("a contest cannot change the measured value or the claim: stage 2 confirms the whole question and the radius is the same", async () => {
    const { w, at } = await guessOpened(false);
    const bakers = [];
    for (const [g, u] of CROWD) {
      const b = await fundedWallet(w, 1_000n);
      expectOk(await place(w, b, at, g * E8, u * P.SOL));
      bakers.push(b);
    }
    expectOk(await resolveGuess(w, at, MEASURED, RIGHT));
    expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
    // An empty page while the one record remains: stage 2, for the admin, who confirms or voids and never recomputes.
    expectOk(await send(w, [await potRereadIx(at, [])]));
    expect(readPot(w, at.pot).contest_state).toBe(2);
    expectOk(await send(w, [await potDecideIx(w.admin, at.pot, P.ContestDecision.Confirm)]));
    const cake = readCake(w, at.cake);
    expect([cake.measured, cake.radius]).toEqual([MEASURED, RIGHT]);
    const entries = await entriesOfGuess(
      w,
      at,
      bakers.map((b) => b.address),
    );
    const { tallyAll, untilConfirmed } = await import("./questions-guess-kit");
    await tallyAll(w, at, entries);
    expect(await untilConfirmed(w, at, entries)).toBe(0);
    expect(readPot(w, at.pot).guess.radius_confirmed).toBe(RIGHT);
    expectOk(await send(w, [await (await import("./questions-pot-settle-kit")).potFinalizeIx(at)]));
    expect(readPot(w, at.pot).snapshot.early_right).toBe(4n * P.SOL);
  });
});
