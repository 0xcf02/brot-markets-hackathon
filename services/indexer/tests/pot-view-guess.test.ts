/**
 * Purpose: the typed guess's view of a pot (src/pot-view-guess.ts, shape api/pot-shapes-guess.ts; Sprint 52, lane qs), from a folded
 *          opening built field by field: nothing is final or measured before `CakeResolved`; the claimed radius and the measured value
 *          are the Cake's; every pass is listed once with the radius it tried, in order; the confirmed radius is the last pass's and only
 *          once the pot was finalized as a decided pot (a refund, a void and an open pot have none); the winners are the guesses inside it
 *          and each guess's distance and place appear only then; one row per wallet in the order of its first join, never sorted by money,
 *          its amount the sum of its joins; the grid's points; a pot with no tally and no entry is finalized with no radius. And the fold
 *          keeps a guess pot's joins and tallies, and no other format's.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, PotSettleMode, VoidReason } from "@brot/sdk/read";

import { foldPot, type Facts } from "../src/pot-fold";
import { guessView } from "../src/pot-view-guess";

const ask = { values: [10_000n, 20_000n, 100n] } as never;
const join = (baker: string, guess: bigint, amount: bigint, joinedAt = 100n) => ({ baker, guess, amount, joinedAt });
const tally = (pass: number, radius: bigint) => ({ pass, radius });

function facts(o: Partial<Pick<Facts, "resolved" | "finalized" | "voided">> & { joins?: unknown[]; tallies?: unknown[] } = {}): Facts {
  return {
    opened: { format: Format.Guess },
    recorded: [{ what: 1, subjects: 1, exponents: [-8] }],
    recordedSlots: [5n],
    resolved: null,
    finalized: null,
    voided: VoidReason.None,
    guessJoins: o.joins ?? [],
    guessTallies: o.tallies ?? [],
    ...o,
  } as unknown as Facts;
}
const resolved = (state = CakeState.Resolved, over: Record<string, unknown> = {}) =>
  ({ data: { state, measured: 15_000n, radius: 300n, ...over }, at: {} }) as Facts["resolved"];
const JOINS = [join("a", 15_100n, 5n), join("b", 14_000n, 7n, 120n), join("a", 15_100n, 3n, 130n), join("c", 15_250n, 1n)];

describe("the typed guess's view", () => {
  test("before CakeResolved: the grid and the guesses only, nothing final, no distance, no radius", () => {
    const v = guessView(facts({ joins: JOINS }), ask);
    expect(v).toMatchObject({
      ...{ kind: "guess", grid: { min: "10000", max: "20000", step: "100", points: "101" }, exponent: -8 },
      ...{ final: false, measured: null, claimed_radius: null, state: "open", passes: [], pass_count: 0 },
      ...{ confirmed_radius: null, winners: null },
    });
    expect(v.guesses.map((g) => [g.baker, g.guess, g.amount, g.distance, g.within])).toEqual([
      ["a", "15100", "8", null, null],
      ["b", "14000", "7", null, null],
      ["c", "15250", "1", null, null],
    ]);
  });

  test("resolved and counting: the measured value, the claim, each pass once; no confirmed radius, no winners yet", () => {
    const v = guessView(
      facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n), tally(1, 300n), tally(2, 250n), tally(2, 250n)] }),
      ask,
    );
    expect([v.final, v.measured, v.claimed_radius, v.state]).toEqual([true, "15000", "300", "counting"]);
    expect([v.passes, v.pass_count]).toEqual([[{ pass: 1, radius: "300" }, { pass: 2, radius: "250" }], 2]);
    expect([v.confirmed_radius, v.winners]).toEqual([null, null]);
    expect(v.guesses.map((g) => [g.distance, g.within])).toEqual([["100", null], ["1000", null], ["250", null]]);
  });

  test("finalized as a decided pot: the confirmed radius is the last pass's, the guesses inside it win", () => {
    const v = guessView(
      facts({
        joins: JOINS,
        resolved: resolved(),
        tallies: [tally(1, 300n), tally(2, 250n)],
        finalized: { settleMode: PotSettleMode.Split } as never,
      }),
      ask,
    );
    expect([v.state, v.confirmed_radius, v.winners]).toEqual(["confirmed", "250", 2]);
    expect(v.guesses.map((g) => g.within)).toEqual([true, false, true]); // 100 and 250 are inside 250, 1,000 is not
  });

  test("a refund finalization, a void and a Cake that did not decide have no radius", () => {
    const refund = guessView(
      facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n)], finalized: { settleMode: PotSettleMode.Refund } as never }),
      ask,
    );
    expect([refund.state, refund.confirmed_radius, refund.winners]).toEqual(["refunded", null, null]);
    const voided = guessView(facts({ joins: JOINS, resolved: resolved(CakeState.Void), voided: VoidReason.UnreadableAccount }), ask);
    expect([voided.final, voided.measured, voided.claimed_radius, voided.state]).toEqual([false, null, null, "refunded"]);
  });

  test("a pot with no entry finalized: confirmed with no radius and no winner", () => {
    const v = guessView(facts({ resolved: resolved(), finalized: { settleMode: PotSettleMode.Split } as never }), ask);
    expect([v.state, v.confirmed_radius, v.winners, v.guesses]).toEqual(["confirmed", null, null, []]);
  });

  test("the fold keeps a guess pot's joins and tallies, never another format's", () => {
    const opened = (format: Format) =>
      ({ event: { name: "PotOpened", slot: 1n, data: { format, answerCount: format === Format.Guess ? 0 : 2, seq: 0n } }, place: {} }) as never;
    const joined = (seq: bigint) =>
      ({
        event: { name: "PotJoined", slot: 2n, data: { seq, baker: "a", answer: 0, guess: 7n, amount: 1n, turboAmount: 0n, usdMicros: 0n, flags: 0 } },
        place: {},
      }) as never;
    const talliedEvent = {
      event: {
        name: "PotTallied",
        slot: 3n,
        data: { seq: 2n, pass: 1, radius: 9n, late: [], lateTurbo: [], weighted: [] },
      },
      place: {},
    } as never;
    const guessPot = foldPot([opened(Format.Guess), joined(1n), talliedEvent])!;
    expect([guessPot.guessJoins.length, guessPot.guessTallies.length]).toEqual([1, 1]);
    const other = foldPot([opened(Format.MultipleChoice), joined(1n), talliedEvent])!;
    expect([other.guessJoins.length, other.guessTallies.length]).toEqual([0, 0]);
  });
});
