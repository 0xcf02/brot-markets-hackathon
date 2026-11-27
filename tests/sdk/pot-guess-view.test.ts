/**
 * Purpose: a typed guess pot's public state (Sprint 52; QUESTION-FORMATS-SPEC 1.0.6 section 6.7): `potPublicState` carries the radius view
 *          of a pot with no answers only (a pot with answers has none, so no existing view changes): no result yet is `none`, the first
 *          pass `counting`, a complete pass that missed `failed` (waiting for `pot_guess_recount`), a later pass `recounting`, and the
 *          confirmed radius `confirmed`; the 30-day backstop counts from the result and goes once the radius is confirmed; the pot's
 *          public state itself (Open, Closed, In review, Final, Paid) is the other pots'. Needs no binary.
 *          Filter: `bun test tests/ -t "a typed guess pot's public state"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { sampleBytes } from "../brot/idl";

const chain: R.ChainTime = { slot: 1n, epoch: 1n, unixTimestamp: 1_800_000_000n };
const pot = (over: Record<string, unknown> = {}): R.Pot => {
  const bytes = sampleBytes("Pot");
  bytes.set([R.ACCOUNT_TAG.pot, R.LAYOUT_VERSION.pot], 0);
  return { ...R.decodePot({ owner: R.PROGRAM_ID, data: bytes }), ...over } as R.Pot;
};
const guessSection = (over: Record<string, unknown> = {}) => ({
  ...pot().guess,
  pass: 1,
  entriesPassed: 0,
  radiusConfirmed: 0n,
  ...over,
});
const RESULT = 1_799_000_000n;
const reviewing = (over: Record<string, unknown>) =>
  pot({
    answerCount: 0,
    status: R.Status.InReview,
    finalAt: 0n,
    voidReason: R.VoidReason.None,
    reviewEndsAt: chain.unixTimestamp + 3_600n,
    resolvedAt: RESULT,
    entryCount: 40,
    ...over,
  });

describe("a typed guess pot's public state", () => {
  test("a pot with answers has no radius view; one with none does", () => {
    const withAnswers = R.potPublicState(
      pot({ answerCount: 3, status: R.Status.Open, entriesCloseAt: 2n * chain.unixTimestamp }),
      chain,
    );
    expect("guess" in withAnswers).toBe(false);
    const open = R.potPublicState(
      pot({ answerCount: 0, status: R.Status.Open, entriesCloseAt: 2n * chain.unixTimestamp, guessState: 0 }),
      chain,
    );
    expect([open.state, open.guess?.phase, open.guess?.radius, open.guess?.backstopAt]).toEqual([
      "Open",
      "none",
      null,
      null,
    ]);
  });

  test("the pass running, a pass that missed, the recount and the confirmed radius", () => {
    const view = (over: Record<string, unknown>) => R.potPublicState(reviewing(over), chain);
    const counting = view({ guessState: 1, guessRadius: 700n, guess: guessSection({ pass: 1, entriesPassed: 12 }) });
    expect(counting.state).toBe("InReview");
    expect(counting.guess).toEqual({
      phase: "counting",
      pass: 1,
      entriesPassed: 12,
      entryCount: 40,
      radius: 700n,
      confirmed: false,
      // Still in review: no pass can run yet, and the backstop is counted from the final moment, which has not come.
      final: false,
      backstopAt: null,
    });
    // An act of the review made the question final: the ordinary 30-day backstop counts from THAT moment, never from the result.
    const FINAL = chain.unixTimestamp - 100n;
    const acted = view({
      guessState: 1,
      guessRadius: 700n,
      guess: guessSection({ pass: 1, entriesPassed: 12 }),
      finalAt: FINAL,
    });
    expect([acted.state, acted.guess?.final, acted.guess?.backstopAt]).toEqual(["Final", true, FINAL + 2_592_000n]);
    expect(
      view({ guessState: 2, guessRadius: 700n, guess: guessSection({ pass: 1, entriesPassed: 40 }) }).guess?.phase,
    ).toBe("failed");
    expect(view({ guessState: 1, guessRadius: 350n, guess: guessSection({ pass: 2 }) }).guess?.phase).toBe(
      "recounting",
    );
    const confirmed = view({
      guessState: 3,
      guessRadius: 350n,
      guess: guessSection({ pass: 2, entriesPassed: 40, radiusConfirmed: 350n }),
    });
    expect(confirmed.guess).toMatchObject({ phase: "confirmed", confirmed: true, radius: 350n, backstopAt: null });
  });

  test("the backstop follows the review window: a 12-hour and a 30-day window lapse at their own moments", () => {
    const THIRTY = 2_592_000n;
    for (const window of [12n * 3_600n, THIRTY]) {
      const lapsed = chain.unixTimestamp - 10n;
      const view = R.potPublicState(
        reviewing({
          guessState: 1,
          guessRadius: 700n,
          guess: guessSection({ pass: 1 }),
          reviewEndsAt: lapsed,
          resolvedAt: lapsed - window,
        }),
        chain,
      );
      expect([view.finalSince, view.guess?.backstopAt]).toEqual([lapsed, lapsed + THIRTY]);
    }
  });

  test("a voided guess pot has no radius, no pass and no backstop", () => {
    const view = R.potPublicState(
      reviewing({
        guessState: 1,
        guessRadius: 700n,
        guess: guessSection({ pass: 1, entriesPassed: 2 }),
        voidReason: R.VoidReason.TeamHouseFailure,
        finalAt: chain.unixTimestamp - 5n,
      }),
      chain,
    );
    expect(view.guess).toMatchObject({ phase: "none", radius: null, confirmed: false, backstopAt: null, final: true });
  });
});
