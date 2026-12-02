/**
 * Purpose: the typed guess's view of a pot (src/pot-view-guess.ts, shape api/pot-shapes-guess.ts; Sprint 52, lane qs), from a folded
 *          opening built field by field: nothing is final or measured before `CakeResolved`, nor once the pot is void; the claimed radius and
 *          the measured value are the Cake's; every pass that ran is listed once with the radius it tried, in order (pass 0 is none); the
 *          confirmed radius is the last pass's and only once the pot was finalized as a decided pot with a guess (a refund, a void, an empty
 *          pot and an open pot have none); the winners are the guesses inside it; the guesses are VALUES ONLY (decision 9): ascending decimal
 *          strings, no wallet, amount, time, distance or flag, at most 2,000 with `guess_count` beside (the nearest the measured value once
 *          it is final); the grid's points. And the fold keeps a guess pot's joins and tallies, and no other format's.
 * Version: 0.2.1 (Sprint 54: the fixtures' tallies carry a confirming pass's counts; 0.2.0, the fix round)
 * Sprint:  52 (lane qs); 54
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, PotSettleMode, VoidReason } from "@brot/sdk/read";

import { GUESS_VALUES_MAX } from "../src/api/pot-shapes-guess";
import { foldPot, type Facts } from "../src/pot-fold";
import { guessView } from "../src/pot-view-guess";

const ask = { values: [10_000n, 20_000n, 100n] } as never;
const join = (baker: string, guess: bigint, amount: bigint, joinedAt = 100n) => ({ baker, guess, amount, joinedAt });
/** A counting tally of a pot with `entries` entries (3 in JOINS): `seq` rises with every one, the pass's last tally completes its entries (`entriesTallied` adds up to them). */
let seq = 0n;
// Sprint 54 (delta L2): the counts are the pass's last tally's own, those of a CONFIRMING pass (one wallet within of ten counting, none inside), which is what the
// program leaves in the event of the pass that confirmed; the pot's last pass is the confirming one in every fixture below.
const tally = (pass: number, radius: bigint, entriesTallied = 3) => ({ pass, radius, seq: seq++, entriesTallied, countTotal: 10, countWithin: 1, countInside: 0 });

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
const split = { settleMode: PotSettleMode.Split } as never;
const refund = { settleMode: PotSettleMode.Refund } as never;

describe("the typed guess's view", () => {
  test("before CakeResolved: the grid and the guess values only, nothing final, no radius", () => {
    const v = guessView(facts({ joins: JOINS }), ask);
    expect(v).toMatchObject({
      ...{ kind: "guess", grid: { min: "10000", max: "20000", step: "100", points: "101" }, exponent: -8 },
      ...{ final: false, measured: null, claimed_radius: null, state: "open", passes: [], pass_count: 0 },
      ...{ confirmed_radius: null, winners: null, guess_count: 3 },
    });
    expect(v.guesses).toEqual(["14000", "15100", "15250"]); // ascending, one a wallet, nothing else
  });

  test("the answer names no wallet, no amount, no time, no distance and no flag anywhere", () => {
    const answer = guessView(facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n)], finalized: split }), ask);
    const json = JSON.stringify(answer, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    for (const secret of ['"a"', '"b"', '"c"', "baker", "amount", "joined_at", "distance", "within"]) expect(json).not.toContain(secret);
    expect(answer.guesses.every((g) => typeof g === "string")).toBe(true);
    expect(Object.keys(answer).sort()).toEqual(
      [...["kind", "grid", "exponent", "final", "measured", "claimed_radius", "passes", "pass_count", "state"]]
        .concat(["confirmed_radius", "winners", "guess_count", "guesses"])
        .sort(),
    );
  });

  test("resolved and counting: the measured value, the claim, each pass once; no confirmed radius, no winners yet", () => {
    const v = guessView(
      facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n), tally(1, 300n), tally(2, 250n), tally(2, 250n)] }),
      ask,
    );
    expect([v.final, v.measured, v.claimed_radius, v.state]).toEqual([true, "15000", "300", "counting"]);
    expect([v.passes, v.pass_count]).toEqual([[{ pass: 1, radius: "300" }, { pass: 2, radius: "250" }], 2]);
    expect([v.confirmed_radius, v.winners]).toEqual([null, null]);
  });

  test("finalized as a decided pot: the confirmed radius is the last pass's, the guesses inside it win", () => {
    const v = guessView(facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n), tally(2, 250n)], finalized: split }), ask);
    expect([v.state, v.confirmed_radius, v.winners, v.guess_count]).toEqual(["confirmed", "250", 2, 3]); // 100 and 250 are inside 250
  });

  test("a radius of 0, one off and huge: the winners count the guess exactly at the radius, never the one beyond it", () => {
    const at = (radius: bigint) =>
      guessView(facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, radius)], finalized: split }), ask).winners;
    // measured 15,000: the guesses are 100, 1,000 and 250 away
    expect([at(0n), at(99n), at(100n), at(101n), at(249n), at(250n), at(999n), at(1_000n), at(10n ** 30n)]).toEqual([0, 0, 1, 1, 1, 2, 2, 3, 3]);
  });

  test("a refund finalization, a void and a Cake that did not decide have no radius", () => {
    const refunded = guessView(facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n)], finalized: refund }), ask);
    expect([refunded.state, refunded.confirmed_radius, refunded.winners]).toEqual(["refunded", null, null]);
    const voided = guessView(facts({ joins: JOINS, resolved: resolved(CakeState.Void), voided: VoidReason.UnreadableAccount }), ask);
    expect([voided.final, voided.measured, voided.claimed_radius, voided.state]).toEqual([false, null, null, "refunded"]);
  });

  test("a contest that voids the pot after CakeResolved takes final, the measured value and the claim back", () => {
    const v = guessView(facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n)], voided: VoidReason.TeamOutsideCause }), ask);
    expect([v.final, v.measured, v.claimed_radius, v.state, v.confirmed_radius, v.winners]).toEqual([false, null, null, "refunded", null, null]);
  });

  test("a refunded pot serves no pass 0: the rent tallies of a refund carry pass 0 and radius 0", () => {
    const never = guessView(
      facts({ joins: JOINS, resolved: resolved(CakeState.Void), voided: VoidReason.UnreadableAccount, tallies: [tally(0, 0n), tally(0, 0n)] }),
      ask,
    );
    expect([never.passes, never.pass_count]).toEqual([[], 0]);
    const later = guessView(facts({ joins: JOINS, resolved: resolved(), tallies: [tally(1, 300n), tally(0, 0n)], finalized: refund }), ask);
    expect(later.passes).toEqual([{ pass: 1, radius: "300" }]); // refunded: no confirmed radius, so none beside the pass
  });

  test("a measure at or below zero voids StaleFeed (lane qp's fix round): refunded, no radius, no measured value, no winners", () => {
    const v = guessView(
      facts({ joins: JOINS, resolved: resolved(CakeState.Void, { measured: 0n, radius: 0n }), voided: VoidReason.StaleFeed, finalized: refund }),
      ask,
    );
    expect([v.state, v.final, v.measured, v.claimed_radius, v.confirmed_radius, v.winners, v.pass_count]).toEqual(["refunded", false, null, null, null, null, 0]);
    expect(v.guess_count).toBe(3); // the guesses were made; every wallet gets everything back
  });

  test("a recount page carries entries_tallied 1 (qp): the passes are counted by their number, never by summing the field", () => {
    // 100 entries confirmed on the third pass: every page of passes 2 and 3 reports one entry tallied (300 if the field were summed)
    const joins = Array.from({ length: 100 }, (_, i) => join(`w${i}`, 14_000n + BigInt(i) * 10n, 1n));
    const pages = (pass: number) => Array.from({ length: 100 }, () => tally(pass, [1_000n, 500n, 250n][pass - 1]!, 1));
    const v = guessView(facts({ joins, resolved: resolved(), tallies: [...pages(1), ...pages(2), ...pages(3)], finalized: split }), ask);
    expect([v.pass_count, v.passes.map((x) => x.pass), v.state, v.confirmed_radius]).toEqual([3, [1, 2, 3], "confirmed", "250"]);
    expect(v.passes.map((x) => x.confirmed_radius)).toEqual([undefined, undefined, "250"]); // only the confirming pass names it, beside the claim it tried
    // the last tally by `seq`, whatever order the store gives them in (red team L5): the same answer from the pages reversed
    const reversed = guessView(facts({ joins, resolved: resolved(), tallies: [...pages(1), ...pages(2), ...pages(3)].reverse(), finalized: split }), ask);
    expect([reversed.confirmed_radius, reversed.pass_count]).toEqual(["250", 3]);
    // a pass that is not whole (an event skipped, parked or not yet seen) is never served as confirmed: no radius, no winners (differential I1)
    const cut = guessView(facts({ joins, resolved: resolved(), tallies: [...pages(1), ...pages(2), ...pages(3).slice(0, 99)], finalized: split }), ask);
    expect([cut.state, cut.confirmed_radius, cut.winners, cut.passes.map((x) => x.confirmed_radius)]).toEqual(["confirmed", null, null, [undefined, undefined, undefined]]);
  });

  test("a pot nobody guessed in, finalized: empty, never confirmed with a null radius", () => {
    const v = guessView(facts({ resolved: resolved(), finalized: split }), ask);
    expect([v.state, v.confirmed_radius, v.winners, v.guess_count, v.guesses]).toEqual(["empty", null, null, 0, []]);
    // The program finalizes a pot with no entry in whatever mode: still empty, never "refunded" (nothing was refunded) nor "confirmed".
    expect(guessView(facts({ resolved: resolved(), finalized: refund }), ask).state).toBe("empty");
  });

  test("more than 2,000 guesses: the smallest 2,000 before the result, the nearest the measured value after, ascending, counted whole", () => {
    const many = Array.from({ length: GUESS_VALUES_MAX + 50 }, (_, i) => join(`w${i}`, BigInt(10_000 + i * 2), 1n));
    const before = guessView(facts({ joins: many }), ask);
    expect([before.guess_count, before.guesses.length, before.guesses[0], before.guesses.at(-1)]).toEqual([2_050, 2_000, "10000", "13998"]);
    const after = guessView(facts({ joins: many, resolved: resolved(CakeState.Resolved, { measured: 14_000n }) }), ask);
    const nums = after.guesses.map(BigInt);
    expect([after.guess_count, nums.length]).toEqual([2_050, 2_000]);
    expect(nums).toEqual([...nums].sort((a, b) => (a < b ? -1 : 1))); // ascending
    expect(nums.every((n) => n >= 10_050n && n <= 17_950n)).toBe(true); // the 2,000 nearest 14,000 hold the middle, not the ends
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
