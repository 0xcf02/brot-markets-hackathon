/**
 * Purpose: the pot on the list surfaces and its routes (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6, 7.9 and 14; Sprint 50):
 *          lane qs's four routes parse through the shared schemas with every uncertain field optional and nullable (an odd
 *          value is null, an odd item is dropped, a route answering less than the example still parses); the answers are
 *          named from the route's `names` in the question's order, every answer listed, never sorted by money; the public
 *          state follows the phase and the chain's time; a demonstration, and a pot the indexer cannot tell about, is never
 *          on a win surface; a hedge never wins; and the API client reads each route. Needs no binary.
 *          Filter: `bun test tests/ -t "a pot on the list surfaces"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { PotAnswerSchema, PotSummarySchema, PotWalletRowSchema, PotWinSchema, potSummaryOf } from "@brot/sdk/schemas";

import { answerNames, cardOf, onWinSurface, rowCardOf, stateOf, walletWon } from "../../app/features/pot/list-model";
import { createPotApi } from "../../app/lib/api-pots";

const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const ETH = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
const BTC = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const ADDR = "5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o";
const OTHER = "6G2dTdHbeKVTyaNMcvgjZvx6c2x4Dq7uAAevsVf1uVNm";

const names = {
  format: "MultipleChoice",
  answer_count: 4,
  deadline_at: "1800600000",
  subjects: [SOL, ETH, BTC].map((key) => ({ source: "PythPrice", field: 0, key, group: 0 })),
  order_desc: false,
  unit: null,
  exponent: -8,
  epochs: null,
  answers: [
    { index: 0, kind: "subject", subject: 0, low: null, high: null },
    { index: 1, kind: "subject", subject: 1, low: null, high: null },
    { index: 2, kind: "subject", subject: 2, low: null, high: null },
    { index: 3, kind: "none", subject: null, low: null, high: null },
  ],
};
const summary = (more: Record<string, unknown> = {}) => ({
  pot: ADDR,
  opening: 1,
  cake: OTHER,
  complete: true,
  house_demo: false,
  origin: "Paid",
  tier: "Loaf",
  currency: "Sol",
  creator: OTHER,
  opens_at: "1800000000",
  entries_close_at: "1800500000",
  deadline_at: "1800600000",
  phase: "open",
  cancelled: false,
  void_reason: null,
  settle_mode: null,
  winners: null,
  wallets: 3,
  prize_lamports: "425000000",
  resolved_at: null,
  closed_at: null,
  closed_slot: null,
  names,
  pools: ["1000000000", "0", "2000000000", "0"],
  ...more,
});
const row = (more: Record<string, unknown> = {}) => ({
  pot: ADDR,
  opening: 1,
  phase: "closed",
  cancelled: false,
  settle_mode: "Split",
  void_reason: null,
  winners: [2],
  house_demo: false,
  currency: "Sol",
  answers: [
    { answer: 2, amount: "2000000000", turbo: "0", joins: 1, paid: "2890000000", turbo_paid: "0", net: "890000000" },
  ],
  put_in: "2000000000",
  received: "2890000000",
  net: "890000000",
  settled: true,
  first_slot: "11",
  last_slot: "12",
  names,
  ...more,
});

describe("a pot on the list surfaces", () => {
  test("the routes parse; an odd field is null, an odd item is dropped, a thin answer still parses", () => {
    expect(PotSummarySchema.parse(summary()).pools).toHaveLength(4);
    expect(PotSummarySchema.parse(summary({ names: "odd", house_demo: "maybe", winners: "x" }))).toMatchObject({
      names: null,
      house_demo: null,
      winners: null,
    });
    const { names: _gone, house_demo: _h, ...thin } = summary();
    expect(PotSummarySchema.parse(thin).names).toBeUndefined();
    expect(potSummaryOf({ pot: 1 })).toBeNull();
    expect(potSummaryOf(summary())).not.toBeNull();
    const detail = PotAnswerSchema.parse({
      ...summary(),
      as_of_slot: "950",
      chain_time: "1800000950",
      snapshot: "odd",
      settled: null,
    });
    expect([detail.snapshot, detail.settled, detail.records]).toEqual([null, null, undefined]);
    expect(PotWalletRowSchema.parse(row({ net: "odd" })).net).toBeNull();
    const win = PotWinSchema.parse({
      as_of_slot: "1",
      chain_time: null,
      key: "k",
      answer: 2,
      put: { amount: "1", turbo: "0", voucher: "0" },
      back: { amount: "2", turbo: "0" },
      settled_at: null,
      pot: summary(),
    });
    expect(win.answer).toBe(2);
  });

  test("answers named from the route's names, in the question's order, every one listed and never sorted", () => {
    expect(answerNames(PotSummarySchema.parse(summary()).names, 4)).toEqual(["SOL", "ETH", "BTC", "None"]);
    expect(answerNames(null, 3)).toEqual(["Answer 1", "Answer 2", "Answer 3"]);
    const ranges = PotSummarySchema.parse(
      summary({
        names: {
          ...names,
          format: "Ranges",
          unit: "price",
          answer_count: 3,
          answers: [
            { index: 0, kind: "range", subject: 0, low: null, high: "6000000000" },
            { index: 1, kind: "range", subject: 0, low: "6000000000", high: "7000000000" },
            { index: 2, kind: "range", subject: 0, low: "7000000000", high: null },
          ],
        },
      }),
    ).names;
    expect(answerNames(ranges, 3)).toEqual(["Below US$60", "US$60 to US$70", "Above US$70"]);
    const card = cardOf(PotSummarySchema.parse(summary()), 1_800_000_100n);
    expect(card.answers.map((a) => [a.name, a.money])).toEqual([
      ["SOL", "1"],
      ["ETH", "0"],
      ["BTC", "2"],
      ["None", "0"],
    ]);
    expect(card.link).toBe(`/p/${ADDR}`);
    expect(cardOf(PotSummarySchema.parse(summary({ opening: 3 })), 1n).link).toBe(`/p/${ADDR}?opening=3`);
    expect(card.kind).toBe("Multiple choice");
  });

  test("the public state from the phase and the chain's time", () => {
    const s = (phase: string, more: Record<string, unknown> = {}) =>
      PotSummarySchema.parse(summary({ phase, ...more }));
    expect(stateOf(s("open"), 1_800_000_100n)).toBe("Open");
    expect(stateOf(s("open"), 1_800_500_000n)).toBe("Closed");
    expect(stateOf(s("in_review"), 0n)).toBe("InReview");
    expect(stateOf(s("contested"), 0n)).toBe("InReview");
    expect(stateOf(s("final"), 0n)).toBe("Final");
    expect(stateOf(s("settling", { settle_mode: "Split" }), 0n)).toBe("Paid");
    expect(stateOf(s("closed", { void_reason: "MissedWindow", settle_mode: "Refund" }), 0n)).toBe("Void");
    expect(stateOf(s("closed", { settle_mode: "Refund" }), 0n)).toBe("Refunded");
    expect(stateOf(s("closed", { cancelled: true }), 0n)).toBe("Refunded");
  });

  test("a demonstration, and a pot the indexer cannot tell about, is never on a win surface; a hedge never wins", () => {
    expect([true, false, null, undefined].map((house_demo) => onWinSurface({ house_demo }))).toEqual([
      false,
      true,
      false,
      false,
    ]);
    const demo = cardOf(PotSummarySchema.parse(summary({ house_demo: true, origin: "House" })), 0n);
    expect(demo.demo).toBe("Demo: Brot controls this account");
    expect(cardOf(PotSummarySchema.parse(summary({ house_demo: null, origin: "House" })), 0n).demo).toBe(
      "This may be a demonstration.",
    );
    expect(cardOf(PotSummarySchema.parse(summary({ house_demo: false })), 0n).demo).toBeNull();
    expect(walletWon(PotWalletRowSchema.parse(row()))).toBe(true);
    // On a winning and a losing answer: a hedge never scores. An unsettled row has not won yet.
    const hedge = row({
      answers: [
        ...row().answers,
        { answer: 1, amount: "1", turbo: "0", joins: 1, paid: null, turbo_paid: null, net: null },
      ],
    });
    expect(walletWon(PotWalletRowSchema.parse(hedge))).toBe(false);
    expect(walletWon(PotWalletRowSchema.parse(row({ settled: false })))).toBe(false);
    expect(walletWon(PotWalletRowSchema.parse(row({ winners: [] })))).toBe(false);
    const mine = rowCardOf(PotWalletRowSchema.parse(row()), 0n);
    expect(mine.answers).toEqual([{ name: "BTC", money: "2", winner: true }]);
  });

  test("the API client reads each route, drops an odd list item and throws the API's own error", async () => {
    const seen: string[] = [];
    const answers: Record<string, unknown> = {
      "/api/v1/pots": { items: [summary(), { pot: 1 }] },
      [`/api/v1/pots/${ADDR}`]: { ...summary(), as_of_slot: "950", chain_time: "1800000950" },
      [`/api/v1/wallets/${OTHER}/pot-entries`]: { items: [row(), { nope: true }] },
    };
    const fake = async (url: string) => {
      const path = new URL(url).pathname;
      seen.push(url.replace("http://api.test", ""));
      return path in answers
        ? new Response(JSON.stringify(answers[path]), { status: 200 })
        : new Response(JSON.stringify({ error: { code: "not_found", message: "no such pot" } }), { status: 404 });
    };
    const api = createPotApi({ base: "http://api.test/", fetch: fake });
    expect(await api.listPots({ closed: true, limit: 5 })).toHaveLength(1);
    expect((await api.getPot(ADDR, 2)).as_of_slot).toBe("950");
    expect(await api.getWalletPots(OTHER, { limit: 10 })).toHaveLength(1);
    await expect(api.getPotWin("sig.0.1")).rejects.toMatchObject({ code: "not_found", status: 404 });
    expect(seen).toEqual([
      "/api/v1/pots?closed=true&limit=5",
      `/api/v1/pots/${ADDR}?opening=2`,
      `/api/v1/wallets/${OTHER}/pot-entries?limit=10`,
      "/api/v1/pot-wins/sig.0.1",
    ]);
  });
});
