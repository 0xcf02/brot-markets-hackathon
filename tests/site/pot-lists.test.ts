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

import { ADDR, row, summary, names } from "./pot-list-fixtures";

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
    expect(answerNames(ranges, 3)).toEqual(["Below US$60", "US$60 to under US$70", "US$70 or more"]);
    const card = cardOf(PotSummarySchema.parse(summary()), 1_800_000_100n);
    expect(card.answers.map((a) => [a.name, a.money])).toEqual([
      ["SOL", "1"],
      ["ETH", "0"],
      ["BTC", "2"],
      ["None", "0"],
    ]);
    expect(card.link).toBe(`/p/${ADDR}`);
    // A pot on chain links to its address alone; a closed pot (its account gone) links to the closed page, which names its
    // opening so a later opening of the same address is never shown in its place (Sprint 51).
    expect(cardOf(PotSummarySchema.parse(summary({ opening: 3 })), 1n).link).toBe(`/p/${ADDR}`);
    expect(cardOf(PotSummarySchema.parse(summary({ phase: "closed", settle_mode: "Split" })), 1n).link).toBe(
      `/p/${ADDR}?opening=1`,
    );
    expect(rowCardOf(PotWalletRowSchema.parse(row({ phase: "closed", opening: 4 })), 1n).link).toBe(
      `/p/${ADDR}?opening=4`,
    );
    expect(rowCardOf(PotWalletRowSchema.parse(row({ phase: "settling" })), 1n).link).toBe(`/p/${ADDR}`);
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
    // A lapsed review (Sprint 51): the phase stays `in_review` until `pot_finalize`, so the chain's time and the route's review
    // end decide; before the end, with no end named (an older indexer) and while contested, the line is as it was.
    const review = { review_ends_at: "1795843200" };
    expect(stateOf(s("in_review", review), 1_795_843_199n)).toBe("InReview");
    expect(stateOf(s("in_review", review), 1_795_843_200n)).toBe("Final");
    expect(stateOf(s("in_review", { review_ends_at: null }), 1_795_843_200n)).toBe("InReview");
    expect(stateOf(s("contested", review), 1_795_843_200n)).toBe("InReview");
    expect(PotSummarySchema.parse(summary({ review_ends_at: "odd" })).review_ends_at).toBeNull();
    expect(PotSummarySchema.parse(summary()).review_ends_at).toBeUndefined();
    // "Paid" only for a split whose payments are done; "Settled" (approved by Ronaldo, 2026-11-26) for one answer only or none right.
    expect(stateOf(s("settling", { settle_mode: "Split" }), 0n)).toBe("Paying");
    expect(stateOf(s("closed", { settle_mode: "Split" }), 0n)).toBe("Paid");
    expect(stateOf(s("closed", { settle_mode: "OneSided" }), 0n)).toBe("Settled");
    expect(stateOf(s("closed", { settle_mode: "NobodyRight" }), 0n)).toBe("Settled");
    expect(stateOf(s("closed", { void_reason: "MissedWindow", settle_mode: "Refund" }), 0n)).toBe("Void");
    expect(stateOf(s("closed", { settle_mode: "Refund" }), 0n)).toBe("Refunded");
    // A cancel is a void (its void reason is CreatorCancelled), never "Refunded".
    expect(stateOf(s("closed", { cancelled: true }), 0n)).toBe("Void");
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
});
