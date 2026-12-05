/**
 * Purpose: a typed guess pot that settled ONE-SIDED (no loser paid anyone) is not told as won, on the three surfaces that told it (Sprint 53, the
 *          Sprint 52 delta red team M1; the fix round, decision D19): the closed page, the list card and the live page. The program settles
 *          one-sided in two cases: nothing lay outside the radius ("Every guess was among the closest, so each entry's own money came back, less any
 *          fee.") and guesses lay outside but their money was too small to pay anyone ("Nobody was paid as a winner: each entry's own money
 *          came back, less any fee."). Each line shows only once the pot is paid; the list card and My entries' row cannot know what lay outside, so they
 *          say the second, which is true either way. Before the snapshot a pot that would settle one-sided never says "share the pot", and
 *          the picture shows no band over a pot that paid no winner. A split is told as before. The bodies are lane qs's route shapes.
 *          Filter: `bun test tests/ -t "a one-sided typed guess"`.
 * Version: 0.2.0
 * Sprint:  53 (lane qw; the fix round)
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
const ALL_WITHIN = "Every guess was among the closest, so each entry's own money came back, less any fee.";
const NOBODY_PAID = "Nobody was paid as a winner: each entry's own money came back, less any fee.";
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
  test("the closed page says its own line by what lay outside, and no winners; a split is told as before", () => {
    const page = closedPotModel(PotAnswerSchema.parse(closed("OneSided")), NOW);
    expect(page.state).toBe("Settled");
    // No snapshot in the body: what lay outside is unknown, so the line that is true either way.
    expect(page.stateLine).toBe(NOBODY_PAID);
    expect(page.stateLine).not.toMatch(/one answer/);
    expect(page.guess?.measuredLine).toBe("The value: US$142.1");
    expect([page.guess?.radiusLine, page.guess?.winnersLine]).toEqual([null, null]);
    expect(JSON.stringify(page.guess)).not.toMatch(SHARES);
    // Nothing outside the radius (early_wrong 0): every guess was among the closest.
    const all = closedPotModel(PotAnswerSchema.parse({ ...closed("OneSided"), snapshot: SNAPSHOT }), NOW);
    expect(all.stateLine).toBe(ALL_WITHIN);
    // Guesses outside (the red team's: 0.04 SOL outside the radius, two of three guesses): nobody was paid, and "closest" is not claimed.
    const some = closedPotModel(
      PotAnswerSchema.parse({ ...closed("OneSided"), snapshot: { ...SNAPSHOT, early_wrong: "40000000" } }),
      NOW,
    );
    expect(some.stateLine).toBe(NOBODY_PAID);
    expect([some.guess?.radiusLine, some.guess?.winnersLine]).toEqual([null, null]);
    // The snapshot's own mode outranks the summary's, as for every pot.
    const snap = closedPotModel(PotAnswerSchema.parse({ ...closed("Split"), snapshot: SNAPSHOT }), NOW);
    expect([snap.guess?.radiusLine, snap.guess?.winnersLine]).toEqual([null, null]);
    const split = closedPotModel(PotAnswerSchema.parse(closed("Split")), NOW);
    expect(split.guess?.winnersLine).toBe("The closest guesses won: 3.");
    expect(split.guess?.radiusLine?.[0]).toBe("The closest guesses share the pot.");
    expect([ALL_WITHIN, NOBODY_PAID]).not.toContain(split.stateLine);
  });

  test("the list card and My entries' row say the line that is true either way; while the payments run they say nothing of winners", () => {
    const settled = PotSummarySchema.parse(closed("OneSided"));
    expect(cardOf(settled, NOW).guessLine).toBe(NOBODY_PAID);
    expect(cardOf(PotSummarySchema.parse(closed("Split")), NOW).guessLine).toBe("The closest guesses won.");
    // Paying: a one-sided settlement that is not yet paid out names no winner either, and says nothing was paid.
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
    expect(mine.guessLine).toBe(NOBODY_PAID);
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
  /** A confirmed guess pot with 5 SOL of early money, `within` of it inside the radius, in the stage the options name. */
  const pot = (o: { mode: R.PotSettleMode | null; within?: bigint; status?: R.Status }): R.Pot => {
    const p = potOf({ money: [], fields: { answerCount: 0, entryCount: 3 } });
    return {
      ...p,
      answerCount: 0,
      entryCount: 3,
      books: { ...p.books, pool: [5n * UNIT, 0n, 0n, 0n, 0n, 0n, 0n, 0n] },
      status: o.status ?? R.Status.Settled,
      resolvedAt: RESULT,
      reviewEndsAt: RESULT + 43_200n,
      finalAt: RESULT + 43_200n,
      guessState: 3,
      ...(o.mode === null ? {} : { settleMode: o.mode }),
      guess: {
        ...p.guess,
        pass: 1,
        entriesPassed: 3,
        stakeWithin: o.within ?? 5n * UNIT,
        weightedWithin: o.within ?? 5n * UNIT,
        turboWithin: 0n,
        weightedTurboWithin: 0n,
        radiusConfirmed: 15n * 100_000_000n,
      },
    } as R.Pot;
  };
  const chain = at(RESULT + 100_000n);
  const page = (o: Parameters<typeof pot>[0]) => guessPageModel({ pot: pot(o), cake: cake(), chain })!;
  const ONE = R.PotSettleMode.OneSided;

  test("the live page, paid: nothing outside is 'among the closest', guesses outside are 'nobody was paid'; no share line, count or band", () => {
    const all = page({ mode: ONE });
    expect([all.oneSided, all.unpaid, all.shared, all.radius, all.radiusLine]).toEqual([
      ALL_WITHIN,
      true,
      false,
      null,
      null,
    ]);
    const model = potPageModel({ pot: pot({ mode: ONE }), cake: cake(), chain });
    expect(model.stateLine).toBe(ALL_WITHIN);
    expect(model.stateLine).not.toMatch(/one answer/);
    // 0.04 SOL outside the radius (the red team's whale with small wallets): the same settlement, told without "closest".
    const some = page({ mode: ONE, within: 5n * UNIT - 40_000_000n });
    expect([some.oneSided, some.unpaid, some.radius, some.radiusLine]).toEqual([NOBODY_PAID, true, null, null]);
    expect(potPageModel({ pot: pot({ mode: ONE, within: 1n }), cake: cake(), chain }).stateLine).toBe(NOBODY_PAID);
    // A split keeps its radius line, count and band.
    const split = page({ mode: R.PotSettleMode.Split, within: 4n * UNIT });
    expect([split.oneSided, split.unpaid, split.shared]).toEqual([null, false, true]);
    expect(split.radius).toBe(15n * 100_000_000n);
    expect(split.radiusLine?.[0]).toBe("The closest guesses share the pot.");
    expect([ALL_WITHIN, NOBODY_PAID]).not.toContain(
      potPageModel({ pot: pot({ mode: R.PotSettleMode.Split }), cake: cake(), chain }).stateLine,
    );
  });

  test("the live page, while the payments run: neither line yet, and still no 'share the pot' (differential L1)", () => {
    const paying = pot({ mode: ONE, status: R.Status.Settling });
    const model = guessPageModel({ pot: paying, cake: cake(), chain })!;
    expect([model.oneSided, model.unpaid, model.radiusLine]).toEqual([null, true, null]);
    const line = potPageModel({ pot: paying, cake: cake(), chain }).stateLine;
    expect(line).toBe("Payments are being made.");
    expect([ALL_WITHIN, NOBODY_PAID]).not.toContain(line);
  });

  test("before the snapshot: a pot whose money outside is zero never says 'share the pot'; with money outside it says only that the closest are known (red team L2)", () => {
    const inReview = { mode: null, status: R.Status.InReview } as const;
    const none = page({ ...inReview });
    expect([none.unpaid, none.shared, none.oneSided, none.radiusLine, none.radius]).toEqual([
      true,
      false,
      null,
      null,
      null,
    ]);
    expect(none.measuredLine).toBe("The value: US$120");
    const left = page({ ...inReview, within: 4n * UNIT });
    expect([left.unpaid, left.shared, left.oneSided]).toEqual([false, false, null]);
    expect(left.radiusLine?.[0]).toBe("The closest guesses are known.");
    expect(JSON.stringify(left.radiusLine)).not.toMatch(/share the pot|win/i);
    expect(left.radius).toBe(15n * 100_000_000n);
  });

  test("before the snapshot: a little money outside the radius, too little to pay anyone, is told as unpaid, at the unit where the snapshot flips (the Sprint 53 delta red team's L1)", () => {
    const inReview = { mode: null, status: R.Status.InReview } as const;
    // 0.04 SOL outside 4.96 SOL within: the snapshot settles it one-sided, so the page never says who shares.
    const little = page({ ...inReview, within: 5n * UNIT - 40_000_000n });
    expect([little.unpaid, little.shared, little.oneSided, little.radiusLine, little.radius]).toEqual([
      true,
      false,
      null,
      null,
      null,
    ]);
    expect(page({ ...inReview, within: 5n * UNIT - 40_000_000n }).paysLine).toBeDefined();
    // The page and the snapshot's own mirror flip at the same lamport: the largest outside money that settles one-sided is unpaid, one
    // lamport more is told as the closest being known.
    const modeAt = (outside: bigint) => R.guessSnapshotMode(pot({ ...inReview, within: 5n * UNIT - outside }));
    let [lo, hi] = [0n, 5n * UNIT - 1n];
    while (hi - lo > 1n) {
      const mid = (lo + hi) / 2n;
      if (modeAt(mid) === ONE) lo = mid;
      else hi = mid;
    }
    expect([modeAt(lo), modeAt(lo + 1n)]).toEqual([ONE, R.PotSettleMode.Split]);
    expect(lo).toBeGreaterThan(0n);
    expect(page({ ...inReview, within: 5n * UNIT - lo }).unpaid).toBe(true);
    const over = page({ ...inReview, within: 5n * UNIT - lo - 1n });
    expect([over.unpaid, over.radiusLine?.[0]]).toEqual([false, "The closest guesses are known."]);
    // No money inside the radius settles one-sided too (the radius confirmed with no winner's money); one lamport inside is a split.
    expect([modeAt(5n * UNIT), modeAt(5n * UNIT - 1n)]).toEqual([ONE, R.PotSettleMode.Split]);
    // Books the mirror cannot read (a late column above its pool) say nothing: the page falls back to "nothing outside".
    const odd = { ...pot({ ...inReview, within: 4n * UNIT }) } as R.Pot;
    odd.books = { ...odd.books, late: [6n * UNIT, 0n, 0n, 0n, 0n, 0n, 0n, 0n] };
    expect(R.guessSnapshotMode(odd)).toBeNull();
  });

  test("the words stay clear of the brand's barred ones, and say 'any fee' (the first baker pays none)", () => {
    for (const line of [ALL_WITHIN, NOBODY_PAID, ...GUESS.known("US$1", "US$2", "US$3")])
      expect(line).not.toMatch(/market|bet|devnet|long|short|odds|over\/under|dead heat|race|Brot/i);
    expect([GUESS.oneSided, GUESS.nobodyPaid]).toEqual([ALL_WITHIN, NOBODY_PAID]);
  });
});
