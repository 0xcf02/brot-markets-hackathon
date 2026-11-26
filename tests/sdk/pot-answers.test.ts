/**
 * Purpose: a pot's answers by name (`potAnswerNames`, QUESTION-FORMATS-SPEC 1.0.5 sections 6.4, 6.5 and 14): F4's answers
 *          are its subjects' tickers in the question's own order, with a last "None" where the question has one more answer
 *          than subjects; F5's are its ranges from the Cake's bounds, a price in US dollars; no names for a Cake of another
 *          format, an unread one, or one with fewer than two answers. Needs no binary.
 *          Filter: `bun test tests/ -t "a pot's answers by name"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { sampleBytes } from "../brot/idl";

const feed = (symbol: string): Uint8Array => {
  const hex = R.MAINNET_FEEDS.find(([, s]) => s === symbol)![0];
  return Uint8Array.from(hex.match(/../g)!.map((b) => Number.parseInt(b, 16)));
};

/** A decoded Cake of `format` with `subjects` priced in order and `answers` answers. */
function cake(format: R.Format, symbols: string[], answers: number, bounds: bigint[] = []): R.Cake {
  const bytes = sampleBytes("Cake");
  bytes.set([R.ACCOUNT_TAG.cake, R.LAYOUT_VERSION.cake], 0);
  const decoded = R.viewCake({ owner: R.PROGRAM_ID, data: bytes });
  const subjects = decoded.subjects.map((s, i) => ({
    ...s,
    source: R.SubjectSource.PythPrice,
    feedId: symbols[i] ? feed(symbols[i]!) : s.feedId,
  }));
  return {
    ...decoded,
    records: decoded.records.map((r, i) => (i === 0 ? { ...r, exponent: -8 } : r)),
    format,
    subjectCount: symbols.length,
    answerCount: answers,
    subjects,
    content: { ...decoded.content, bounds: [...bounds, ...Array(7).fill(0n)].slice(0, 7) },
  };
}

describe("a pot's answers by name", () => {
  test("multiple choice: the subjects' tickers in the question's order; a last None where there is one more answer", () => {
    const four = cake(
      R.Format.MultipleChoice,
      ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD", "Crypto.JUP/USD"],
      4,
    );
    expect(R.potAnswerNames(four)).toEqual(["SOL", "ETH", "BTC", "JUP"]);
    const none = cake(R.Format.MultipleChoice, ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"], 4);
    expect(R.potAnswerNames(none)).toEqual(["SOL", "ETH", "BTC", "None"]);
  });

  test("ranges: below the first bound, between the bounds, above the last, a price in US dollars", () => {
    const e8 = 100_000_000n;
    const five = cake(R.Format.Ranges, ["Crypto.SOL/USD"], 5, [60n * e8, 70n * e8, 80n * e8, 90n * e8]);
    expect(R.potAnswerNames(five)).toEqual([
      "Below US$60",
      "US$60 to under US$70",
      "US$70 to under US$80",
      "US$80 to under US$90",
      "US$90 or more",
    ]);
    const cents = cake(R.Format.Ranges, ["Crypto.SOL/USD"], 3, [(1_250n * e8) / 10n, (1_350n * e8) / 10n]);
    expect(R.potAnswerNames(cents)).toEqual(["Below US$125", "US$125 to under US$135", "US$135 or more"]);
    expect(R.potAnswerNames(cake(R.Format.Ranges, ["Crypto.SOL/USD"], 3, [(12_345n * e8) / 100n, 130n * e8]))![0]).toBe(
      "Below US$123.45",
    );
  });

  test("no names for another format, an unread Cake or fewer than two answers", () => {
    expect(R.potAnswerNames(null)).toBeNull();
    expect(R.potAnswerNames(undefined)).toBeNull();
    expect(R.potAnswerNames(cake(R.Format.Duel, ["Crypto.SOL/USD"], 2))).toBeNull();
    expect(R.potAnswerNames(cake(R.Format.MultipleChoice, ["Crypto.SOL/USD"], 1))).toBeNull();
    expect(R.potAnswerNames(cake(R.Format.Ranges, ["Crypto.SOL/USD"], 0))).toBeNull();
  });
});
