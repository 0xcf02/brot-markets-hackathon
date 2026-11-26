/**
 * Purpose: the keeper's reading of F10 and F11 Cakes, pure (Sprint 51, lane qs; QUESTION-FORMATS-SPEC 1.0.5 sections 6.10 and
 *          6.11): the baselines and the measures of up to ten price subjects are due at the opening and at the deadline, each
 *          measure after its own baseline, a Cake is decidable once every record is made, a record's window lapsed or a mark
 *          (a stale proof, a changed exponent) says it will void; the house curves' question 95 is ten stamps, no baseline,
 *          decided once all are made or the grace is over, as 68's. Nothing of these formats needs a rule of their own: they
 *          ride the records of Sprint 47 and 50, and this holds that they do.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Format, SubjectSource } from "@brot/sdk/read";

import { bit, cakeDecidable, missingRecords } from "../src/cake-rules";
import { cake, D, G, O } from "./kit/cake-fixture";

const prices = (n: number) => Array.from({ length: n }, () => SubjectSource.PythPrice);
const all = (n: number, what: 0 | 1) => Array.from({ length: n }, (_, i) => bit(i, what)).reduce((a, b) => a | b, 0);

describe("F10 on ten prices", () => {
  const c = (recorded = 0) => cake({ sources: prices(10), format: Format.HowMany, recorded });
  test("ten baselines are due at the opening and ten measures wait for them, then are due at the deadline", () => {
    const rows = missingRecords(c(), O, 0n, true);
    expect(rows.length).toBe(20);
    expect(rows.filter((m) => m.what === 0).every((m) => m.window === "due" && m.at === O)).toBe(true);
    expect(rows.filter((m) => m.what === 1).every((m) => m.window === "later")).toBe(true);
    const withBaselines = missingRecords(c(all(10, 0)), D, 0n, true).filter((m) => m.what === 1);
    expect(withBaselines.map((m) => [m.subject, m.window, m.at])).toEqual(
      Array.from({ length: 10 }, (_, i) => [i, "due", D]),
    );
  });

  test("decidable once every record is made, a window has lapsed or a mark says it will void, not before", () => {
    expect(cakeDecidable(c(all(10, 0)), D + 10n, 0n, true)).toBe(false);
    expect(cakeDecidable(c(all(10, 0) | all(10, 1)), D + 10n, 0n, true)).toBe(true);
    expect(cakeDecidable(c(all(10, 0)), D + BigInt(G) + 1n, 0n, true)).toBe(true); // a measure nobody recorded
    expect(
      cakeDecidable(cake({ sources: prices(10), format: Format.HowMany, stale: bit(3, 0) }), O + 1n, 0n, true),
    ).toBe(true);
    expect(cakeDecidable(cake({ sources: prices(10), format: Format.HowMany, exp: bit(9, 1) }), O + 1n, 0n, true)).toBe(
      true,
    );
  });
});

describe("F11 on three prices, and question 95's ten curves", () => {
  test("three baselines and three measures, as the Cake of question 63", () => {
    const c = cake({ sources: prices(3), format: Format.Ranking });
    expect(missingRecords(c, O, 0n, true).map((m) => [m.subject, m.what, m.window])).toEqual([
      [0, 0, "due"],
      [0, 1, "later"],
      [1, 0, "due"],
      [1, 1, "later"],
      [2, 0, "due"],
      [2, 1, "later"],
    ]);
  });

  test("ten curves are ten stamps with no baseline, decided when all are made or the grace is over", () => {
    const c = (recorded = 0) =>
      cake({
        sources: Array.from({ length: 10 }, () => SubjectSource.DbcGraduation),
        format: Format.HowMany,
        recorded,
      });
    expect(missingRecords(c(), D, 0n, true).map((m) => m.what)).toEqual(Array(10).fill(1));
    expect(cakeDecidable(c(all(9, 1)), D + 10n, 0n, true)).toBe(false);
    expect(cakeDecidable(c(all(10, 1)), D + 10n, 0n, true)).toBe(true);
    expect(cakeDecidable(c(all(9, 1)), D + BigInt(G) + 1n, 0n, true)).toBe(true);
  });
});
