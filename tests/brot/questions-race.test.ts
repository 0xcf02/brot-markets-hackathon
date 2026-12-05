/**
 * Purpose: F8 "a race" on Pyth prices (questions 85 and 86 on the feeds with fixtures) through the binary in LiteSVM, in SOL
 *          and in USDC (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 15; Sprint 51): decided early and paid after its
 *          review window before the deadline, a later touch refused, an earlier one replacing the first while the book is
 *          open, a touch of another subject in the same minute tying, a stale minute reverting without a void, the join
 *          buffer and the percent baselines, "none by the deadline", and the book's rules (I24). Needs the SBF build.
 *          Filter: `bun test tests/ -t "race"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { joinPot } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import {
  book,
  clockAt,
  closeOut,
  installLive,
  LIVE,
  raceAsk,
  recordPrices,
  resolveAtClose,
  touch,
  type Feed,
} from "./questions-new-kit";
import { expectError, expectOk, fundedWallet, send, type Sent } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

import { BTC_HIT, FEEDS, opened, type Opened, resolveNow, SOL_HIT, TARGETS, expectKeys } from "./questions-race-kit";

describe("race", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: decided early, its book closes one review window after the first touch and it pays before the deadline`, async () => {
      const o = await opened({ usdc });
      const { w, at, live, opens, deadline } = o;
      expectOk(at.sent);
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [
        usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n),
        usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n),
      ];
      expectOk(await joinPot(w, bakers[0]!, at, 0, unit, { live }));
      expectOk(await joinPot(w, bakers[1]!, at, 1, 2n * unit, { live }));
      const t0 = opens + 1_200n;
      clockAt(w, t0 + 30n);
      expect(book(w, at).closes).toBe(deadline + 3_600n);
      expectOk(await touch(w, at, 1, "SOL", t0, SOL_HIT));
      const first = book(w, at);
      expect(first.info).toBe(t0);
      expect(first.closes).toBe(t0 + 30n + BigInt(first.hold));
      // A joiner after the touch is locked out; the question waits for its book.
      expectError(await joinPot(w, await fundedWallet(w, 10n), at, 0, P.SOL, { live }), "PotLocked");
      expectError(await resolveNow(o), "NotResolvableYet");
      expectOk(await resolveAtClose(w, at));
      const cake = readCake(w, at.cake);
      expect([cake.winners, cake.event_at, cake.state]).toEqual([0b010, t0, 1]);
      const pot = readPot(w, at.pot);
      expect(pot.resolved_at < deadline).toBe(true);
      expect(pot.review_ends_at).toBe(pot.resolved_at + BigInt(pot.review_window_secs));
      await closeOut(w, at, bakers, usdc);
    });
  }

  test("a later touch is refused, an earlier one replaces the first while the book is open, the same minute ties", async () => {
    const o = await opened();
    const { w, at, opens } = o;
    const t0 = opens + 1_200n;
    clockAt(w, t0 + 300n);
    expectOk(await touch(w, at, 1, "SOL", t0 + 120n, SOL_HIT));
    const first = book(w, at);
    // A later minute, of the same subject or of another, can never change the winner.
    expectError(await touch(w, at, 1, "SOL", t0 + 180n, SOL_HIT), "TouchNotEarlier");
    expectError(await touch(w, at, 0, "BTC", t0 + 180n, BTC_HIT), "TouchNotEarlier");
    // An earlier one replaces it; the book's close does not move (I24: once, by the first touch).
    expectOk(await touch(w, at, 1, "SOL", t0, SOL_HIT));
    const second = book(w, at);
    expect([second.info, second.closes, second.cake.records[1].event_at]).toEqual([t0, first.closes, t0]);
    // The same minute again is not earlier; the same minute of another subject ties.
    expectError(await touch(w, at, 1, "SOL", t0, SOL_HIT), "TouchNotEarlier");
    expectOk(await touch(w, at, 0, "BTC", t0, BTC_HIT));
    expect(book(w, at).closes).toBe(first.closes);
    expectOk(await resolveAtClose(w, at));
    expect(readCake(w, at.cake).winners).toBe(0b011);
  });

  test("a stale minute, another exponent or a price short of its target reverts: no void, no change", async () => {
    const { w, at, opens } = await opened();
    const t0 = opens + 600n;
    clockAt(w, t0 + 300n);
    const before = book(w, at);
    expectError(await touch(w, at, 1, "SOL", t0, SOL_HIT, 61n), "TouchProofStale");
    const [odd] = await proofsAt(w, t0, [[FIXTURE.SOL, SOL_HIT]], 2n, -9);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 3, 0b10, [odd!], t0)]), "PriceExponentChanged");
    expectError(await touch(w, at, 1, "SOL", t0, 139n * E8), "TouchNotReached");
    expectError(await touch(w, at, 0, "BTC", t0, 99_999n * E8), "TouchNotReached");
    const after = book(w, at);
    expect([after.cake.state, after.cake.recorded, after.info, after.closes]).toEqual([0, 0, 0n, before.closes]);
    // The minute is not lost: a fresh proof of it is taken.
    expectOk(await touch(w, at, 1, "SOL", t0, SOL_HIT));
  });

  test("the minute and the book: off the grid, outside the question, two subjects at once, after the book closed", async () => {
    const { w, at, opens, deadline } = await opened();
    const t0 = opens + 600n;
    clockAt(w, t0 + 300n);
    expectError(await touch(w, at, 1, "SOL", t0 + 1n, SOL_HIT), "BadInstructionData");
    expectError(await touch(w, at, 1, "SOL", opens - 60n, SOL_HIT), "RecordOutOfWindow");
    expectError(await touch(w, at, 1, "SOL", deadline + 60n, SOL_HIT), "RecordOutOfWindow");
    const proofs = await proofsAt(w, t0, [
      [FIXTURE.BTC, BTC_HIT],
      [FIXTURE.SOL, SOL_HIT],
    ]);
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 3, 0b11, proofs, t0)]), "BadInstructionData");
    expectKeys(await send(w, [cakeRecordIx(at.cake, at.pot, 3, 0b10, [], t0)]));
    // A record of the kind a race does not take.
    expectError(await send(w, [cakeRecordIx(at.cake, at.pot, 4, 0b10, [], 0n)]), "InstructionNotBuilt");
    expectOk(await touch(w, at, 1, "SOL", t0, SOL_HIT));
    clockAt(w, book(w, at).closes);
    expectError(await touch(w, at, 0, "BTC", t0, BTC_HIT), "RecordOutOfWindow");
  });

  test("none by the deadline is the last answer, decided when the book's hour after the deadline ends", async () => {
    const o = await opened();
    const { w, at, live, deadline } = o;
    const baker = await fundedWallet(w, 100n);
    expectOk(await joinPot(w, baker, at, 2, P.SOL, { live }));
    clockAt(w, deadline + 3_599n);
    expectError(await resolveNow(o), "NotResolvableYet");
    expectOk(await resolveAtClose(w, at));
    const cake = readCake(w, at.cake);
    expect([cake.winners, cake.event_at]).toEqual([0b100, deadline]);
  });
});
