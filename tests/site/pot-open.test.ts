/**
 * Purpose: a pot's creation draft and the question it names (`askOf`, QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5 and 8.2;
 *          Sprint 50): "which rises most" and "which falls most" over three to eight distinct prices from the devnet list
 *          (the order set for the second), ranges over one price in two to seven strictly increasing bounds, the deadline
 *          raised to the 300 s grid, and each unfinished draft a gap, never a thrown error. The draft's question is the one
 *          the SDK's `preparePotOpening` accepts: the bytes of its key are the program's. Needs no binary.
 *          Filter: `bun test tests/ -t "a pot's creation draft"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import {
  askOf,
  boundsOf,
  deadlineOf,
  FIRST_DRAFT,
  priceChoices,
  type PotDraft,
} from "../../app/features/pot-open/question";

const NOW = 1_800_000_007n;
const draft = (more: Partial<PotDraft> = {}): PotDraft => ({ ...FIRST_DRAFT, ...more });
const asked = (d: PotDraft) => {
  const q = askOf(d, NOW);
  if (!("ask" in q)) throw new Error(`a gap: ${q.gap}`);
  return q.ask;
};

describe("a pot's creation draft", () => {
  test("which rises most, which falls most: three to eight distinct prices by their index in the devnet list", () => {
    const rises = asked(draft());
    const list = R.feedsOf("devnet").map(([, symbol]) => symbol);
    expect([rises.format, rises.answerCount, rises.orderDesc]).toEqual([R.Format.MultipleChoice, 3, false]);
    expect(rises.subjects.map((s) => list[s.feedIndex!])).toEqual([
      "Crypto.SOL/USD",
      "Crypto.ETH/USD",
      "Crypto.BTC/USD",
    ]);
    expect(rises.subjects.every((s) => s.source === R.SubjectSource.PythPrice)).toBe(true);
    expect(asked(draft({ shape: "falls" })).orderDesc).toBe(true);
    const eight = priceChoices()
      .slice(0, 8)
      .map((c) => c.symbol);
    expect(asked(draft({ tickers: eight })).answerCount).toBe(8);
    expect(
      askOf(
        draft({
          tickers: priceChoices()
            .slice(0, 9)
            .map((c) => c.symbol),
        }),
        NOW,
      ),
    ).toEqual({ gap: "tickers" });
    expect(askOf(draft({ tickers: ["Crypto.SOL/USD", "Crypto.ETH/USD"] }), NOW)).toEqual({ gap: "tickers" });
    expect(askOf(draft({ tickers: ["Crypto.SOL/USD", "Crypto.SOL/USD", "Crypto.ETH/USD"] }), NOW)).toEqual({
      gap: "tickers",
    });
    expect(askOf(draft({ tickers: ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.NOPE/USD"] }), NOW)).toEqual({
      gap: "tickers",
    });
  });

  test("ranges: one price and two to seven strictly increasing bounds, in US dollars at exponent -8", () => {
    const e8 = 100_000_000n;
    const ranges = asked(draft({ shape: "ranges", tickers: ["Crypto.SOL/USD"], bounds: "60, 70.5, 80" }));
    expect([ranges.format, ranges.answerCount, ranges.subjects.length]).toEqual([R.Format.Ranges, 4, 1]);
    expect(ranges.values).toEqual([60n * e8, 705n * (e8 / 10n), 80n * e8]);
    for (const bounds of ["", "60", "60, 60", "70, 60", "a, b", "1, 2, 3, 4, 5, 6, 7, 8", "1.123456789, 2"])
      expect([bounds, askOf(draft({ shape: "ranges", bounds }), NOW)]).toEqual([bounds, { gap: "bounds" }]);
    expect(boundsOf("1, 2, 3, 4, 5, 6, 7")).toHaveLength(7);
    expect(askOf(draft({ shape: "ranges", tickers: [], bounds: "1, 2" }), NOW)).toEqual({ gap: "tickers" });
  });

  test("the deadline is whole days from now, on the 300 s grid, from 1 to 365; anything else is a gap", () => {
    expect(deadlineOf(NOW, "7")).toBe(1_800_605_100n);
    expect(Number(deadlineOf(NOW, "7")! % 300n)).toBe(0);
    expect(deadlineOf(NOW, " 1 ")).toBe(1_800_086_700n);
    for (const days of ["", "0", "366", "1.5", "-1", "abc", "1e2"])
      expect([days, deadlineOf(NOW, days)]).toEqual([days, null]);
    expect(askOf(draft({ days: "0" }), NOW)).toEqual({ gap: "days" });
    expect(asked(draft({ days: "30" })).deadlineAt).toBe(deadlineOf(NOW, "30")!);
  });

  test("the question is the one the SDK keys: its question key follows the program's rule", () => {
    const rises = asked(draft());
    const key = R.potKeyOf(rises, R.Currency.Sol, NOW, "devnet");
    expect(key).toHaveLength(32);
    // Another order is another question: "falls most" over the same prices is a different pot.
    expect(R.potKeyOf(asked(draft({ shape: "falls" })), R.Currency.Sol, NOW, "devnet")).not.toEqual(key);
  });
});
