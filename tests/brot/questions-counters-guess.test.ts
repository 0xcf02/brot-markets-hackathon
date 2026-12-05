/**
 * Purpose: question 81, "guess a house DAMM v2 pool's LP fees this week" (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2 and 6.7, Sprint 54),
 *          through the binary in LiteSVM, in SOL and in USDC: the house opens a typed guess on a pool's counter, every wallet places
 *          its guess on the grid, the measure is recorded together after the deadline, and the measured value the radius pass centres
 *          on is the pool's GROWTH from the opening, not its level; the pot is then tallied, finalized, settled and closed to the last
 *          unit with the sort's radius and with wrong claims. Needs the SBF build. Filter: `bun test tests/ -t "counter guess"`.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on sources 6 and 8)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { readCake } from "./questions-cake-read";
import { addresses, setDamm } from "./questions-counters-kit";
import { BASELINE, CROWD, GROWTH, opened, resolved } from "./questions-counters-guess-kit";
import { entriesOfGuess, place, sortedRadius, toSnapshot } from "./questions-guess-kit";
import { ask, openPot, PotFormat, readPot, ZERO } from "./questions-pot-kit";
import { gone, settleAll } from "./questions-pot-settle-kit";
import { expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

describe("counter guess (question 81)", () => {
  test("the house opens it with an operator and a baseline; a wallet is refused; a grid past an i64 is refused", async () => {
    const r = await opened(false);
    expectOk(r.at.sent);
    const cake = readCake(r.w, r.at.cake);
    expect([cake.format, cake.answer_count, cake.recorded, cake.records[0].baseline]).toEqual([8, 0, 0b1, BASELINE]);
    const [pool] = await addresses(1);
    setDamm(r.w, pool!, { lpA: 1n });
    const a = ask(r.w, {
      format: PotFormat.Guess,
      answerCount: 0,
      counters: [{ pool: pool! }],
      values: [0n, 100n, 10n],
    });
    expectError((await openPot(r.w, a, "paid", { extra: [pool!] })).sent, "SourceNotPublic");
    expectError((await openPot(r.w, a, "house", { extra: [pool!] })).sent, "CakeContentInvalid"); // no operator
    const wide = ask(r.w, {
      format: PotFormat.Guess,
      answerCount: 0,
      counters: [{ pool: pool! }],
      values: [0n, 2n ** 63n, 2n ** 43n],
    });
    expectError(
      (await openPot(r.w, { ...wide, operators: [r.pool, ZERO] }, "house", { extra: [pool!] })).sent,
      "CakeContentInvalid",
    );
  });

  test("a counter names no feed: a stray feed_index is refused, so one question has one encoding", async () => {
    const r = await opened(false);
    const [pool] = await addresses(1);
    setDamm(r.w, pool!, { lpA: 1n });
    const guess = (feedIndex: number) =>
      ask(r.w, {
        format: PotFormat.Guess,
        answerCount: 0,
        counters: [{ pool: pool! }],
        values: [0n, 100n, 10n],
        operators: [r.pool, ZERO],
        marks: [{ feed_index: feedIndex }],
      });
    expectError((await openPot(r.w, guess(3), "house", { extra: [pool!] })).sent, "CakeContentInvalid");
    expectOk((await openPot(r.w, guess(0), "house", { extra: [pool!] })).sent);
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: the measured value is the growth; the right claim confirms, wrong ones are recounted, every unit has a payee`, async () => {
      const rows = CROWD.map(([g]) => ({ guess: g }));
      const right = sortedRadius(rows, GROWTH)!;
      for (const claim of [right, 0n, right + 1n, 10_000n]) {
        const { w, at, pool } = await opened(usdc);
        void pool;
        const unit = usdc ? 10n * USD : P.SOL;
        const bakers = [];
        for (const [g, u] of CROWD) {
          const b = usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
          expectOk(await place(w, b, at, g, u * unit));
          bakers.push(b);
        }
        expectOk(await resolved({ w, at, pool }, GROWTH, claim));
        const cake = readCake(w, at.cake);
        expect([cake.measured, cake.radius]).toEqual([GROWTH, claim]);
        const entries = await entriesOfGuess(
          w,
          at,
          bakers.map((b) => b.address),
        );
        await toSnapshot(w, at, entries);
        const pot = readPot(w, at.pot);
        expect([pot.guess_state, pot.guess.radius_confirmed]).toEqual([3, right]);
        // Every step keeps the books equal to the vault (`stepBooks`), and the pot closes to the last unit.
        await settleAll(
          w,
          at,
          bakers.map((b) => b.address),
          { payer: pot.payer, finalized: true },
        );
        for (const a of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, a)).toBe(true);
      }
    });
  }

  test("a counter that fell below its baseline is a counter nobody can read: the pot voids", async () => {
    const r = await opened(false);
    expectOk(r.at.sent);
    expectOk(await place(r.w, await fundedWallet(r.w, 100n), r.at, 300n, P.SOL));
    expectOk(await resolved(r, -1n, 0n));
    expect(readCake(r.w, r.at.cake).state).toBe(2);
    expect(readCake(r.w, r.at.cake).void_reason).toBe(P.VoidReason.UnreadableAccount);
  });
});
