/**
 * Purpose: a typed guess pot that settled ONE-SIDED (every early entry lay within the confirmed radius, so no loser paid anyone) is not told
 *          as won, on the three surfaces that told it (Sprint 53, the Sprint 52 delta red team M1): the closed page, the list card and the
 *          live page. Each shows one line of its own ("Every guess was among the closest, so each entry came back, less the fee.") and no
 *          "The closest guesses won", no "share the pot" and no winners' count; the state line of a guess never says "one answer". A split
 *          settlement is told as before. The bodies are lane qs's route shapes (the guess view's final shape).
 *          Filter: `bun test tests/ -t "a one-sided typed guess"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema } from "@brot/sdk/schemas";

import { closedPotModel } from "../../app/features/pot/closed-model";
import { GUESS } from "../../app/features/pot/guess-copy";
import { guessPageModel } from "../../app/features/pot/guess-model";
import { cardOf, rowCardOf } from "../../app/features/pot/list-model";
import { potPageModel } from "../../app/features/pot/model";
import { at, cakeOf, OPENS, potOf, UNIT } from "./pot-fixtures";
import { row, SOL, summary } from "./pot-list-fixtures";

const NOW = 1_801_000_000n;
const ONE_SIDED = "Every guess was among the closest, so each entry came back, less the fee.";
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
const view = {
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
  winners: 3,
  guess_count: 3,
  guesses: ["14000000000", "14100000000", "14200000000"],
};
const closed = (mode: string, more: Record<string, unknown> = {}) => ({
  ...summary({
    phase: "closed",
    settle_mode: mode,
    winners: [0],
    house_demo: false,
    names,
    pools: ["5000000000", "0", "0", "0", "0", "0", "0", "0"],
    wallets: 3,
    ...more,
  }),
  as_of_slot: "950",
  chain_time: "1800000950",
  view,
});
const SNAPSHOT = {
  mode: "OneSided",
  early_right: "5000000000",
  early_wrong: "0",
  weighted_right: "5000000000",
  fee: "50000000",
  share: "0",
  distributable: "0",
  turbo_fee: "0",
  turbo_distributable: "0",
  backstop: false,
};
const SHARES = /share the pot|won|winning/i;

describe("a one-sided typed guess", () => {
  test("the closed page says its own line and no winners; a split is told as before", () => {
    const page = closedPotModel(PotAnswerSchema.parse(closed("OneSided")), NOW);
    expect(page.state).toBe("Settled");
    expect(page.stateLine).toBe(ONE_SIDED);
    expect(page.stateLine).not.toMatch(/one answer/);
    expect(page.guess?.measuredLine).toBe("The value: US$142.1");
    expect([page.guess?.radiusLine, page.guess?.winnersLine]).toEqual([null, null]);
    expect(JSON.stringify(page.guess)).not.toMatch(SHARES);
    // The snapshot's own mode outranks the summary's, as for every pot.
    const snap = closedPotModel(PotAnswerSchema.parse({ ...closed("Split"), snapshot: SNAPSHOT }), NOW);
    expect([snap.guess?.radiusLine, snap.guess?.winnersLine]).toEqual([null, null]);
    const split = closedPotModel(PotAnswerSchema.parse(closed("Split")), NOW);
    expect(split.guess?.winnersLine).toBe("The closest guesses won: 3.");
    expect(split.guess?.radiusLine?.[0]).toBe("The closest guesses share the pot.");
    expect(split.stateLine).not.toBe(ONE_SIDED);
  });

  test("the list card and My entries' row say it too; while the payments run they say nothing of winners", () => {
    const settled = PotSummarySchema.parse(closed("OneSided"));
    expect(cardOf(settled, NOW).guessLine).toBe(ONE_SIDED);
    expect(cardOf(PotSummarySchema.parse(closed("Split")), NOW).guessLine).toBe("The closest guesses won.");
    // Paying: a one-sided settlement that is not yet paid out names no winner either.
    const paying = PotSummarySchema.parse(closed("OneSided", { phase: "settling", settled: null }));
    const payingCard = cardOf(paying, NOW);
    expect([payingCard.state, payingCard.guessLine]).toEqual(["Paying", null]);
    const mine = rowCardOf(
      row({
        names,
        settle_mode: "OneSided",
        phase: "closed",
        winners: [0],
        answers: [{ answer: 0, amount: "1" }],
      }) as never,
      NOW,
    );
    expect(mine.guessLine).toBe(ONE_SIDED);
    expect(JSON.stringify(settled)).toBeTruthy();
  });

  const cake = (): R.Cake => {
    const base = cakeOf({
      format: R.Format.Guess,
      symbols: ["Crypto.SOL/USD"],
      answers: 0,
      state: R.CakeState.Resolved,
    });
    return {
      ...base,
      measured: 120n * 100_000_000n,
      content: {
        ...base.content,
        guessMin: 10n * 100_000_000n,
        guessMax: 410n * 100_000_000n,
        guessStep: 100_000_000n,
        deadlineAt: OPENS + 604_800n,
      },
    };
  };
  const RESULT = OPENS + 700_000n;
  const pot = (mode: R.PotSettleMode): R.Pot => {
    const p = potOf({ money: [], fields: { answerCount: 0, entryCount: 3 } });
    return {
      ...p,
      answerCount: 0,
      entryCount: 3,
      books: { ...p.books, pool: [5n * UNIT, 0n, 0n, 0n, 0n, 0n, 0n, 0n] },
      status: R.Status.Settled,
      resolvedAt: RESULT,
      reviewEndsAt: RESULT + 43_200n,
      finalAt: RESULT + 43_200n,
      guessState: 3,
      settleMode: mode,
      guess: { ...p.guess, pass: 1, entriesPassed: 3, radiusConfirmed: 15n * 100_000_000n },
    } as R.Pot;
  };

  test("the live page: its own line, no 'share the pot', no 'one answer' in the state line; a split keeps its radius line", () => {
    const chain = at(RESULT + 100_000n);
    const one = guessPageModel({ pot: pot(R.PotSettleMode.OneSided), cake: cake(), chain })!;
    expect(one.oneSided).toBe(ONE_SIDED);
    expect(one.radiusLine).toBeNull();
    const model = potPageModel({ pot: pot(R.PotSettleMode.OneSided), cake: cake(), chain });
    expect(model.stateLine).toBe(ONE_SIDED);
    expect(model.stateLine).not.toMatch(/one answer/);
    const split = guessPageModel({ pot: pot(R.PotSettleMode.Split), cake: cake(), chain })!;
    expect(split.oneSided).toBeNull();
    expect(split.radiusLine?.[0]).toBe("The closest guesses share the pot.");
    expect(potPageModel({ pot: pot(R.PotSettleMode.Split), cake: cake(), chain }).stateLine).not.toBe(ONE_SIDED);
    expect(GUESS.oneSided).toBe(ONE_SIDED);
  });

  test("the words stay clear of the brand's barred ones", () => {
    expect(ONE_SIDED).not.toMatch(/market|bet|devnet|long|short|odds|over\/under|dead heat|race|Brot/i);
  });
});
