/**
 * Purpose: the sentences of Sprint 51's fix round, item 3 (lane qw), the first half: F10 says what the program counts ("by more than M%", no clause at
 *          M = 0 [ORCH under delegation 2026-11-26]), proved at exactly M against the verdict mirror; a route with no `view` never
 *          words a question falsely (a Clock question is not a house curve, F10 prints its own M or the minimum's name); "decided early"
 *          is said by one rule on the page and the lists (an uncontested review only); the closed page keeps the four formats' rules, the
 *          measured period and each subject's own exponent. Needs no binary.
 *          Filter: `bun test tests/ -t "the fix round's sentences"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema } from "@brot/sdk/schemas";

import { closedPotModel } from "../../app/features/pot/closed-model";
import { cardOf } from "../../app/features/pot/list-model";
import { questionOf } from "../../app/features/pot/question-line";
import { POT_COPY } from "../../app/features/pot/copy";
import { DEADLINE } from "./pot-fixtures";
import { cakeOfNew } from "./pot-new-fixtures";
import { names as fixtureNames, summary } from "./pot-list-fixtures";

const E8 = 100_000_000n;
const six = ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"];

/** A F10 question over three prices that all end `measure` against a baseline of 100. */
function counted(mBps: bigint, measure: bigint) {
  const cake = cakeOfNew({ format: R.Format.HowMany, symbols: six, answers: 3, bounds: [1n, 2n], threshold: mBps });
  return {
    ...cake,
    records: cake.records.map((r) => ({ ...r, baseline: 100n * E8, measure: measure * E8 })),
  };
}
const names = (cake: R.Cake) => R.potAnswerNames(cake) ?? [];

describe("the fix round's sentences", () => {
  test("F10 at exactly M is not counted, and its sentence says 'more than'; at M = 0 it has no M clause", () => {
    // Every price ends exactly 5% up on an M of 5%: the program counts none (answer 0), and the sentence says "more than".
    const exact = counted(500n, 105n);
    expect(R.countWinners(exact)).toBe(1 << 0);
    expect(questionOf(exact, names(exact))).toContain(" higher than at the opening by more than 5%: ");
    expect(questionOf(exact, names(exact))).not.toContain("at least");
    // One basis point under M counts all three.
    expect(R.countWinners(counted(499n, 105n))).not.toBe(1 << 0);
    // M = 0: an equal end counts nobody and the sentence names no minimum, the note keeps the equal rule.
    const zero = counted(0n, 100n);
    expect(R.countWinners(zero)).toBe(1 << 0);
    const line = questionOf(zero, names(zero));
    expect(line).toContain(" higher than at the opening: ");
    expect(line).not.toMatch(/by (more than|at least)/);
    expect(R.countWinners(counted(0n, 101n))).not.toBe(1 << 0);
    // Lower: "lower than at the opening by more than 5%".
    const lower = { ...counted(500n, 95n), content: { ...counted(500n, 95n).content, orderDesc: true } };
    expect(R.countWinners(lower)).toBe(1 << 0);
    expect(questionOf(lower, names(lower))).toContain(" lower than at the opening by more than 5%: ");
  });

  const route = (more: Record<string, unknown>) =>
    PotAnswerSchema.parse({
      ...summary({ phase: "closed", settle_mode: "Split", winners: [0], closed_at: "1800650000" }),
      as_of_slot: "1",
      chain_time: "1800700000",
      ...more,
    });
  const sol = fixtureNames.subjects[0]!.key;
  const eth = fixtureNames.subjects[1]!.key;

  test("a route with no view never words a question falsely", () => {
    const base = { deadline_at: "1800600000", order_desc: false, unit: null, exponent: null, epochs: null };
    const clock = route({
      pools: ["1", "2", "3"],
      names: {
        ...base,
        format: "When",
        answer_count: 3,
        subjects: [{ source: "Clock", field: 0, key: null, group: 0 }],
        answers: [
          { index: 0, kind: "range", low: null, high: "1800100000" },
          { index: 1, kind: "range", low: "1800100000", high: "1800600000" },
          { index: 2, kind: "none" },
        ],
      },
    });
    const said = closedPotModel(clock, 1_800_700_000n).question;
    expect(said.startsWith("When: before ")).toBe(true);
    expect(said).not.toContain("house curve");
    // A house curve is told by its own subject's source, even with no view.
    const curve = route({
      pools: ["1", "2", "3"],
      names: {
        ...base,
        format: "When",
        answer_count: 3,
        subjects: [{ source: "DbcGraduation", field: 0, key: sol, group: 0 }],
        answers: clock.names!.answers,
      },
    });
    expect(closedPotModel(curve, 1_800_700_000n).question).toContain("does the house curve graduate");
    // F10 with no view: no "at least", no M invented; it names the minimum.
    const count = route({
      pools: ["1", "2", "3"],
      names: {
        ...base,
        format: "HowMany",
        answer_count: 3,
        subjects: [sol, eth, sol].map((key) => ({ source: "PythPrice", field: 0, key, group: 0 })),
        answers: [
          { index: 0, kind: "range", low: null, high: "1" },
          { index: 1, kind: "range", low: "1", high: "2" },
          { index: 2, kind: "range", low: "2", high: null },
        ],
      },
    });
    const line = closedPotModel(count, 1_800_700_000n).question;
    expect(line).toContain("higher than at the opening by more than its minimum change: ");
    expect(line).not.toContain("at least");
    // With its view, the route prints its own M, or none at 0.
    const withView = (bps: number) =>
      closedPotModel(
        {
          ...count,
          view: {
            kind: "count",
            direction: "higher",
            threshold_bps: bps,
            range_edges: ["1", "2"],
            subjects: [],
            count: null,
          },
        },
        1_800_700_000n,
      ).question;
    expect(withView(0)).toContain("higher than at the opening: ");
    expect(withView(250)).toContain("higher than at the opening by more than 2.5%: ");
  });
});
