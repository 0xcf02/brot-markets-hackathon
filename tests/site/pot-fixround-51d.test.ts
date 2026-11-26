/**
 * Purpose: the sentences of Sprint 51's fix round, item 3 (lane qw), the second half: a closed race scales each subject's target by its
 *          own exponent (a two-exponent test); the closed page keeps the four formats' rules, the measured period and a ranking's
 *          direction; "decided early" is said by one rule on the page and the lists (an uncontested review only, the book's own close
 *          when the list serves it). Needs no binary.
 *          Filter: `bun test tests/ -t "the closed page's sentences"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema } from "@brot/sdk/schemas";

import { closedPotModel } from "../../app/features/pot/closed-model";
import { cardOf } from "../../app/features/pot/list-model";
import { POT_COPY } from "../../app/features/pot/copy";
import { DEADLINE } from "./pot-fixtures";
import { names as fixtureNames, summary } from "./pot-list-fixtures";

const route = (more: Record<string, unknown>) =>
  PotAnswerSchema.parse({
    ...summary({ phase: "closed", settle_mode: "Split", winners: [0], closed_at: "1800650000" }),
    as_of_slot: "1",
    chain_time: "1800700000",
    ...more,
  });
const sol = fixtureNames.subjects[0]!.key;
const eth = fixtureNames.subjects[1]!.key;

describe("the closed page's sentences", () => {
  test("a closed race scales each subject's target by its own exponent", () => {
    const base = { deadline_at: "1800600000", order_desc: null, unit: null, exponent: -8, epochs: null };
    const target = (value: string, exponent: number | null) => ({ kind: "price", value, price: value, exponent });
    const race = route({
      pools: ["1", "2", "0"],
      names: {
        ...base,
        format: "Race",
        answer_count: 3,
        subjects: [sol, eth].map((key) => ({ source: "PythPrice", field: 0, key, group: 0 })),
        answers: [
          { index: 0, kind: "subject", subject: 0 },
          { index: 1, kind: "subject", subject: 1 },
          { index: 2, kind: "none" },
        ],
      },
      view: {
        kind: "race",
        hold_secs: 43_200,
        book_closes_at: null,
        first_touch_minute: null,
        subjects: [
          { subject: 0, direction: "up", target: target("14000000000", -8), touch: null, replaced: [] },
          { subject: 1, direction: "up", target: target("350000000", -6), touch: null, replaced: [] },
        ],
      },
    });
    const line = closedPotModel(race, 1_800_700_000n).question;
    expect(line).toContain("SOL at or above US$140");
    expect(line).toContain("ETH at or above US$350");
  });

  test("the closed page keeps the four formats' rules and the measured period; a ranking says its direction", () => {
    const subjects = [sol, eth].map((key) => ({ source: "PythPrice", field: 0, key, group: 0 }));
    const make = (format: string, extra: Record<string, unknown>) =>
      route({
        pools: ["1", "2", "3"],
        names: {
          format,
          answer_count: 3,
          deadline_at: "1800600000",
          subjects,
          order_desc: false,
          unit: null,
          exponent: null,
          epochs: null,
          answers: [0, 1, 2].map((index) => ({ index, kind: "range", low: String(index), high: String(index + 1) })),
          ...extra,
        },
      });
    const count = closedPotModel(make("HowMany", {}), 1_800_700_000n);
    expect(count.notes).toContain(POT_COPY.equalRule);
    expect(count.measuredLine).toBe(
      `From the opening (${R.formatUtc(1_800_000_000n)}) to ${R.formatUtc(1_800_600_000n).slice(0, 10)}`,
    );
    const lowest = closedPotModel(make("Ranking", { order_desc: true }), 1_800_700_000n);
    expect(lowest.notes).toContain(POT_COPY.rankRule(true));
    expect(lowest.measuredLine).not.toBeNull();
    const when = closedPotModel(
      make("When", { subjects: [{ source: "Clock", field: 0, key: null, group: 0 }] }),
      1_800_700_000n,
    );
    expect(when.notes).toContain(POT_COPY.periodRule);
    expect(when.measuredLine).toBeNull();
    const stamps = closedPotModel(
      make("Race", {
        subjects: [
          { source: "DbcGraduation", field: 0, key: sol, group: 0 },
          ...subjects.slice(0, 1).map((s) => ({ ...s, source: "DbcGraduation" })),
        ],
      }),
      1_800_700_000n,
    );
    expect(stamps.notes).toContain(POT_COPY.stampRule);
    expect(stamps.notes).not.toContain(POT_COPY.raceRule);
    const percent = closedPotModel(
      make("Race", { subjects: subjects.map((s) => ({ ...s, field: 1 })) }),
      1_800_700_000n,
    );
    expect(percent.measuredLine).not.toBeNull();
    expect(percent.notes).toContain(POT_COPY.raceRule);
  });

  test("'decided early' is one rule on the page and the lists: an uncontested review only", () => {
    const race = { ...fixtureNames, format: "Race", answer_count: 4 };
    const card = (more: Record<string, unknown>, now = 1_800_500_000n) =>
      cardOf(
        PotSummarySchema.parse(
          summary({
            names: race,
            phase: "in_review",
            resolved_at: "1800400000",
            deadline_at: "1800600000",
            review_ends_at: "1800900000",
            ...more,
          }),
        ),
        now,
      );
    expect(card({}).early).toBe(true);
    expect(card({ phase: "contested" }).early).toBe(false);
    expect(card({ phase: "final" }).early).toBe(false);
    // A review nobody acted in is final at its end: no promise of a payment after it.
    expect(card({}, 1_800_900_000n).early).toBe(false);
    // The book's own close decides when the list serves it: a book closed before the deadline and resolved after it is early.
    expect(card({ resolved_at: "1800700000", book_closes_at: "1800300000" }).early).toBe(true);
    expect(card({ resolved_at: "1800400000", book_closes_at: String(DEADLINE + 100n) }).early).toBe(false);
  });
});
