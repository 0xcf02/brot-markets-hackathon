/**
 * Purpose: a typed guess pot on every surface that is not the live page (Sprint 52's fix round, coordinator M3, differential M1, red team
 *          M1): the closed page, the lists' cards, My entries' rows and the win card know the format. The question is the catalogue's
 *          sentence, the value that was measured, the confirmed radius and "The closest guesses" are the result, never "Answer 1 · 100% ·
 *          Winner"; a void and a pot with no entry have their own lines; nothing is "being counted" on a closed pot; no answers are listed.
 *          The bodies are lane qs's route shapes (the guess view's final shape, `s52-qs-routes.txt` item 3).
 *          Filter: `bun test tests/ -t "a typed guess on the closed page"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";

import { PotAnswerSchema, PotSummarySchema } from "@brot/sdk/schemas";

import { closedPotModel } from "../../app/features/pot/closed-model";
import { cardOf, rowCardOf } from "../../app/features/pot/list-model";
import { sharedPotWinOf } from "../../app/features/victory/shared-pot-win-api";
import { ADDR, OTHER, row, SOL, summary } from "./pot-list-fixtures";

const NOW = 1_801_000_000n;
const names = {
  format: "Guess",
  answer_count: 0,
  deadline_at: "1800600000",
  subjects: [{ source: "PythPrice", field: 0, key: SOL, group: 0 }],
  order_desc: false,
  unit: "price",
  exponent: -8,
  epochs: null,
  answers: [],
};
const view = (more: Record<string, unknown> = {}) => ({
  kind: "guess",
  grid: { min: "10000000000", max: "20000000000", step: "100000000", points: "101" },
  exponent: -8,
  final: true,
  measured: "14210000000",
  claimed_radius: "300000000",
  passes: [{ pass: 1, radius: "300000000" }],
  pass_count: 1,
  state: "confirmed",
  confirmed_radius: "300000000",
  winners: 2,
  guess_count: 3,
  guesses: ["14000000000", "14100000000", "15000000000"],
  ...more,
});
const closed = (more: Record<string, unknown> = {}, v: Record<string, unknown> = {}) => ({
  ...summary({
    phase: "closed",
    settle_mode: "Split",
    winners: [0],
    house_demo: false,
    names,
    pools: ["5000000000", "0", "0", "0", "0", "0", "0", "0"],
    wallets: 3,
    ...more,
  }),
  as_of_slot: "950",
  chain_time: "1800000950",
  view: view(v),
});

describe("a typed guess on the closed page, the lists and the win card", () => {
  test("the closed page: the question in words, the value, the radius and the closest guesses; no answers, no winner mark", () => {
    const page = closedPotModel(PotAnswerSchema.parse(closed()), NOW);
    expect(page.question).toStartWith("Guess SOL's closing value on ");
    expect(page.answers).toEqual([]);
    expect(page.state).toBe("Paid");
    expect(page.standing).toBe("3 guesses, 5 SOL entered so far");
    expect(page.guess?.measuredLine).toBe("The value: US$142.1");
    expect(page.guess?.radiusLine).toEqual([
      "The closest guesses share the pot.",
      "A guess wins if it is within US$3 of the value: from US$139.1 to US$145.1.",
    ]);
    expect(page.guess?.winnersLine).toBe("The closest guesses won: 2.");
    const said = JSON.stringify(page);
    expect(said).not.toMatch(/Answer 1|"winner":true|being counted/);
  });

  test("a void has no value and no radius, and a pot with no entry says so; neither is called paid", () => {
    const voided = closedPotModel(
      PotAnswerSchema.parse(
        closed(
          { void_reason: "TeamHouseFailure", settle_mode: "Refund", winners: null },
          {
            state: "refunded",
            final: false,
            measured: null,
            claimed_radius: null,
            confirmed_radius: null,
            winners: null,
          },
        ),
      ),
      NOW,
    );
    expect(voided.state).toBe("Void");
    expect(voided.guess).toEqual({ measuredLine: null, radiusLine: null, winnersLine: null, nobody: false });
    expect(voided.paidLine).toBeNull();
    // A technical failure says so, and names neither Brot nor the price service as the cause (a stale feed at the deadline reads the same).
    for (const reason of ["TeamHouseFailure", "StaleFeed", "ExponentChanged", "MissedWindow"]) {
      const line = closedPotModel(
        PotAnswerSchema.parse(closed({ void_reason: reason, settle_mode: "Refund", winners: null })),
        NOW,
      ).stateLine;
      expect([reason, line]).toEqual([reason, expect.stringContaining("technical failure")]);
      expect(line).not.toMatch(/Brot|price service|Pyth/);
    }
    const empty = closedPotModel(
      PotAnswerSchema.parse(
        closed(
          { wallets: 0, pools: ["0", "0", "0", "0", "0", "0", "0", "0"], settle_mode: "Refund", winners: null },
          { state: "empty", winners: null, confirmed_radius: null, guess_count: 0, guesses: [] },
        ),
      ),
      NOW,
    );
    expect(empty.guess?.nobody).toBe(true);
    expect(empty.guess?.radiusLine).toEqual([
      "Nobody placed a guess.",
      "There is nothing to count and nothing to pay.",
    ]);
    expect(empty.state).toBe("Refunded");
  });

  test("the lists' cards and My entries' rows say the question and the closest guesses, never an answer with a winner", () => {
    const summaryOf = PotSummarySchema.parse(closed());
    const card = cardOf(summaryOf, NOW);
    expect([card.answers, card.guessLine, card.question?.startsWith("Guess SOL")]).toEqual([
      [],
      "The closest guesses won.",
      true,
    ]);
    const mine = rowCardOf(
      row({
        names,
        answers: [
          {
            answer: 0,
            amount: "2000000000",
            turbo: "0",
            joins: 1,
            paid: "5000000000",
            turbo_paid: "0",
            net: "3000000000",
          },
        ],
        winners: [0],
        settle_mode: "Split",
        net: "3000000000",
        settled: true,
      }) as never,
      NOW,
    );
    expect([mine.answers, mine.guessLine]).toEqual([[], "The closest guesses won."]);
    // Open and under way: the line says how the pot is decided, with no winner yet.
    const open = cardOf(
      PotSummarySchema.parse(closed({ phase: "open", settle_mode: null, winners: null })),
      NOW - 500_000n,
    );
    expect([open.answers, open.guessLine]).toEqual([[], "The closest guesses win and share the pot."]);
    // Another format keeps its answers.
    expect(cardOf(PotSummarySchema.parse(summary()), NOW).answers).toHaveLength(4);
  });

  test("the win card of a guess names the question in words, never 'A guess'", () => {
    const shared = sharedPotWinOf({
      as_of_slot: "950",
      chain_time: "1800000950",
      key: `${"5".repeat(87)}.0.0`,
      answer: 0,
      put: { amount: "2000000000", turbo: "0", voucher: "0" },
      back: { amount: "5000000000", turbo: "0" },
      settled_at: "1800700000",
      pot: closed(),
    });
    expect(shared?.win.question).toStartWith("Guess SOL's closing value on ");
    expect(shared?.win.answers).toEqual([0]);
    expect(ADDR).toBe(shared?.pot.pot);
    expect(OTHER).toBeDefined();
  });
});
