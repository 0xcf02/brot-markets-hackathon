/**
 * Purpose: a pot's creation draft and the question it names (`askOf`, QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5 and 8.2;
 *          Sprint 50): "which rises most" and "which falls most" over three to eight distinct prices from the devnet list
 *          (the order set for the second); ranges on one price in two to seven strictly increasing bounds typed in US dollars
 *          and stored at the exponent the feed's live account holds (a draft with no exponent yet is a gap); ranges on the
 *          Clock in whole milliseconds on the next epoch E and E + 1 with a deadline an hour before E + 2 at the measured pace
 *          (a draft with no pace yet is a gap); the deadline raised to the 300 s grid; and each unfinished draft a gap, never a
 *          thrown error. Needs no binary. Filter: `bun test tests/ -t "a pot's creation draft"`.
 * Version: 0.2.0 (Sprint 50: F5; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import {
  askOf,
  boundsOf,
  clockDeadline,
  deadlineOf,
  FIRST_DRAFT,
  priceChoices,
  type PotDraft,
  type PotWorld,
} from "../../app/features/pot-open/question";

const NOW = 1_800_000_007n;
const chain: R.ChainTime = { slot: 1_047n * 432_000n + 100_000n, epoch: 1_047n, unixTimestamp: NOW };
const world = (over: Partial<PotWorld> = {}): PotWorld => ({ chain, exponent: -8, pace: null, ...over });
const pace: R.EpochPace = { epochStartTimestamp: NOW - 40_000n, epochSchedule: R.MAINNET_EPOCH_SCHEDULE };
const draft = (more: Partial<PotDraft> = {}): PotDraft => ({ ...FIRST_DRAFT, ...more });
const asked = (d: PotDraft, w: PotWorld = world()) => {
  const q = askOf(d, w);
  if (!("ask" in q)) throw new Error(`a gap: ${q.gap}`);
  return q.ask;
};

describe("a pot's creation draft", () => {
  test("which rises most, which falls most: three to eight distinct prices by their index in the devnet list", () => {
    const rises = asked(draft());
    const list = R.feedsOf("devnet").map(([, symbol]) => symbol);
    expect([rises.format, rises.answerCount, rises.orderDesc]).toEqual([R.Format.MultipleChoice, 3, false]);
    // The picks (SOL, ETH, BTC) are named in the program's canonical order, ascending by feed id: BTC, SOL, ETH (Sprint 52's fix:
    // the program refuses a list that is not ascending, tests/sdk/pot-formats-box.test.ts).
    expect(rises.subjects.map((s) => list[s.feedIndex!])).toEqual([
      "Crypto.BTC/USD",
      "Crypto.SOL/USD",
      "Crypto.ETH/USD",
    ]);
    expect(asked(draft({ shape: "falls" })).orderDesc).toBe(true);
    const names = (n: number) =>
      priceChoices()
        .slice(0, n)
        .map((c) => c.symbol);
    expect(asked(draft({ tickers: names(8) })).answerCount).toBe(8);
    const gap = (tickers: string[]) => askOf(draft({ tickers }), world());
    expect(gap(names(9))).toEqual({ gap: "tickers" });
    expect(gap(["Crypto.SOL/USD", "Crypto.ETH/USD"])).toEqual({ gap: "tickers" });
    expect(gap(["Crypto.SOL/USD", "Crypto.SOL/USD", "Crypto.ETH/USD"])).toEqual({ gap: "tickers" });
    expect(gap(["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.NOPE/USD"])).toEqual({ gap: "tickers" });
  });

  test("ranges on a price: one price, bounds in US dollars stored at the live exponent, two to seven, strictly increasing", () => {
    const ranges = (bounds: string, w = world()) =>
      askOf(draft({ shape: "ranges", tickers: ["Crypto.SOL/USD"], bounds }), w);
    const got = ranges("60, 70.5, 80");
    if (!("ask" in got)) throw new Error("a gap");
    expect([got.ask.format, got.ask.answerCount, got.ask.subjects.length]).toEqual([R.Format.Ranges, 4, 1]);
    expect(got.ask.values).toEqual([6_000_000_000n, 7_050_000_000n, 8_000_000_000n]);
    // The exponent is the feed's own: at -6 the same words are different integers.
    const six = ranges("60, 70.5", world({ exponent: -6 }));
    expect("ask" in six && six.ask.values).toEqual([60_000_000n, 70_500_000n]);
    for (const bounds of [
      "",
      "60",
      "60, 60",
      "70, 60",
      "a, b",
      "1, 2, 3, 4, 5, 6, 7, 8",
      "1.123456789, 2",
      "0.000000001, 1",
    ])
      expect([bounds, ranges(bounds)]).toEqual([bounds, { gap: "bounds" }]);
    expect(ranges("60, 70", world({ exponent: null }))).toEqual({ gap: "price" });
    expect(askOf(draft({ shape: "ranges", tickers: [], bounds: "1, 2" }), world())).toEqual({ gap: "tickers" });
    expect(boundsOf("1, 2, 3, 4, 5, 6, 7")).toHaveLength(7);
  });

  test("ranges on the Clock: E the next epoch, E + 1, whole milliseconds, a deadline an hour before E + 2 at the pace", () => {
    const slot = (bounds: string, w = world({ pace })) => askOf(draft({ shape: "slot", bounds }), w);
    const got = slot("400, 500, 600");
    if (!("ask" in got)) throw new Error("a gap");
    expect([got.ask.format, got.ask.answerCount, got.ask.subjects[0]!.source]).toEqual([
      R.Format.Ranges,
      4,
      R.SubjectSource.Clock,
    ]);
    expect([got.ask.epochStart, got.ask.epochEnd, got.ask.values]).toEqual([1_048n, 1_049n, [400n, 500n, 600n]]);
    expect(got.ask.deadlineAt).toBe(clockDeadline(chain, pace));
    expect(got.ask.deadlineAt % 300n).toBe(0n);
    // Inside E + 1's window at that pace: after E starts, no later than E + 2 starts.
    expect(got.ask.deadlineAt > R.projectedStart(1_048n, chain, pace)).toBe(true);
    expect(got.ask.deadlineAt <= R.projectedStart(1_050n, chain, pace)).toBe(true);
    for (const bounds of ["", "400", "500, 400", "4.5, 5", "1, 2, 3, 4, 5, 6, 7, 8"])
      expect([bounds, slot(bounds)]).toEqual([bounds, { gap: "bounds" }]);
    expect(slot("400, 500", world({ pace: null }))).toEqual({ gap: "pace" });
    expect(boundsOf("400, 500", null)).toEqual([400n, 500n]);
  });

  test("the deadline is whole days from now, on the 300 s grid, from 1 to 365; anything else is a gap", () => {
    expect(deadlineOf(NOW, "7")).toBe(1_800_605_100n);
    expect(Number(deadlineOf(NOW, "7")! % 300n)).toBe(0);
    expect(deadlineOf(NOW, " 1 ")).toBe(1_800_086_700n);
    for (const days of ["", "0", "366", "1.5", "-1", "abc", "1e2"])
      expect([days, deadlineOf(NOW, days)]).toEqual([days, null]);
    expect(askOf(draft({ days: "0" }), world())).toEqual({ gap: "days" });
    expect(asked(draft({ days: "30" })).deadlineAt).toBe(deadlineOf(NOW, "30")!);
  });

  test("the question is the one the SDK keys: its question key follows the program's rule", () => {
    const rises = asked(draft());
    const key = R.potKeyOf(rises, R.Currency.Sol, NOW, "devnet");
    expect(key).toHaveLength(32);
    // Another order is another question: "falls most" over the same prices is a different pot.
    expect(R.potKeyOf(asked(draft({ shape: "falls" })), R.Currency.Sol, NOW, "devnet")).not.toEqual(key);
    // A level question hashes no opening: the same ranges opened at another time key alike.
    const level = asked(draft({ shape: "ranges", tickers: ["Crypto.SOL/USD"], bounds: "60, 70" }));
    expect(R.potKeyOf(level, R.Currency.Sol, NOW, "devnet")).toEqual(
      R.potKeyOf(level, R.Currency.Sol, NOW + 400n, "devnet"),
    );
  });
});
