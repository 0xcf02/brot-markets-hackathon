/**
 * Purpose: more of a pot's page after the fix round of Sprint 50 (coordinator M3, M10): a Clock question locked at its epoch
 *          (not "Open" after, the lock named, the question's end apart from the entry close), and the rent that comes back, the
 *          measured period and each subject's change. Needs no binary. Filter: `bun test tests/ -t "a pot's page, after the fix round, b"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { POT_COPY } from "../../app/features/pot/copy";
import { potPageModel } from "../../app/features/pot/model";
import { changesOf, closeOf } from "../../app/features/pot/model-parts";
import { answerNames } from "../../app/features/pot/list-model";
import { at, cakeOf, DEADLINE, OPENS, potOf, UNIT } from "./pot-fixtures";

describe("a pot's page, after the fix round, b", () => {
  test("a Clock question locks at its epoch: it does not read Open after, and says when entries really close", () => {
    const base = cakeOf({ format: R.Format.Ranges, symbols: ["Crypto.SOL/USD"], answers: 3, bounds: [400n, 600n] });
    const clock = {
      ...base,
      subjects: base.subjects.map((s) => ({ ...s, source: R.SubjectSource.Clock })),
      content: { ...base.content, epochStart: 700n, epochEnd: 701n },
    };
    const pot = potOf({ money: [UNIT, UNIT, 0n] });
    const before = potPageModel({ pot, cake: clock, chain: { ...at(OPENS + 1n), epoch: 700n } });
    expect([before.stateWord, before.answers.every((a) => a.join !== null)]).toEqual(["Open", true]);
    const after = potPageModel({ pot, cake: clock, chain: { ...at(OPENS + 2n), epoch: 701n } });
    expect([after.stateWord, after.state.closedBecause]).toEqual(["Entries closed", "locked"]);
    expect(after.answers.every((a) => a.join === null && a.payLine === null)).toBe(true);
    expect(after.closeLine).toBe(POT_COPY.locked);
    // Without the pace the page names the lock; the question's end is its own line, never "Entries close".
    expect(before.closeLine).toContain(POT_COPY.closeLock);
    expect(before.endsLine).toBe(`The question ends: ${R.formatUtc(pot.deadlineAt)}`);
    expect(closeOf(base, pot.entriesCloseAt)).toBe(`Entries close: ${R.formatUtc(pot.entriesCloseAt)}`);
  });

  test("the rent that comes back, the measured period and each subject's change appear on the page", () => {
    const page = potPageModel({ pot: potOf({ money: [UNIT, UNIT, 0n] }), cake: cakeOf({}), chain: at(OPENS + 5n) });
    expect(page.rentLine).toMatch(
      /^Opening this question locked about [\d.]+ SOL in rent\. It comes back when the pot closes\.$/,
    );
    expect(page.measuredLine).toBe(`From the opening (${R.formatUtc(OPENS)}) to ${R.formatUtc(DEADLINE).slice(0, 10)}`);
    const resolved = cakeOf({ state: R.CakeState.Resolved, winners: 0b100 });
    const records = resolved.records.map((r, i) =>
      i < 3 ? { ...r, baseline: 100n, measure: [101n, 90n, 110n][i]!, baselineSlot: 1n, measureSlot: 2n } : r,
    );
    expect(changesOf({ ...resolved, records })).toEqual(["+1.00%", "-10.00%", "+10.00%"]);
    // Never before the Cake resolves, and never a subject without both records.
    expect(changesOf({ ...cakeOf({}), records })).toEqual([]);
    expect(changesOf({ ...resolved, records: resolved.records.map((r) => ({ ...r, measureSlot: 0n })) })).toEqual([
      null,
      null,
      null,
    ]);
    const ranges = potPageModel({
      pot: potOf({ money: [0n, 0n, 0n] }),
      cake: cakeOf({ format: R.Format.Ranges, symbols: ["Crypto.SOL/USD"], answers: 3, bounds: [1n, 2n] }),
      chain: at(OPENS + 1n),
    });
    expect(ranges.measuredLine).toBeNull();
  });

  test("a price bound is read at the exponent the Cake stores, never at a guess: 0 is 0, and a list without one says 'Answer n'", () => {
    const cake = cakeOf({ format: R.Format.Ranges, symbols: ["Crypto.SOL/USD"], answers: 3, bounds: [60n, 70n] });
    const withExponent = (exponent: number) => ({
      ...cake,
      records: cake.records.map((r, i) => (i === 0 ? { ...r, exponent } : r)),
    });
    expect(R.potAnswerNames(withExponent(0))).toEqual(["Below US$60", "US$60 to under US$70", "US$70 or more"]);
    expect(R.potAnswerNames(withExponent(-10))![0]).toBe("Below US$0.0000000060");
    const route = (exponent: number | null) => ({
      format: "Ranges",
      answer_count: 3,
      deadline_at: "1",
      subjects: [],
      order_desc: null,
      unit: "price" as const,
      exponent,
      epochs: null,
      answers: [
        { index: 0, kind: "range" as const, subject: null, low: null, high: "2000000" },
        { index: 1, kind: "range" as const, subject: null, low: "2000000", high: "3000000" },
        { index: 2, kind: "range" as const, subject: null, low: "3000000", high: null },
      ],
    });
    expect(answerNames(route(null), 3)).toEqual(["Answer 1", "Answer 2", "Answer 3"]);
    expect(answerNames(route(-10), 3)[0]).toBe("Below US$0.0002");
  });
});
