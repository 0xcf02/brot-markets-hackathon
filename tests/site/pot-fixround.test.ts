/**
 * Purpose: the words and figures of a pot's page after the fix round of Sprint 50 (red team H-1, M-1, L-6; coordinator M2, M3,
 *          M5, M6, M7, M9, M10; diff audit H1, M3): what an entry of a size would receive (never a rate per SOL, never a floor),
 *          the F-07 note with the creator's share, "Paid" only when payments are done and someone was paid ("Settled", approved
 *          by Ronaldo on 2026-11-26, for one answer only and for nobody right), a lapsed review read as final, a Clock
 *          question locked at its epoch, the winners named in review and Final, the void lines by reason, the rent, the
 *          measured period and each subject's change. Needs no binary. Filter: `bun test tests/ -t "a pot's page, after the fix round"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { POT_COPY } from "../../app/features/pot/copy";
import { moneyText, potPageModel, potQuote } from "../../app/features/pot/model";
import { changesOf, closeOf, stateKeyOf } from "../../app/features/pot/model-parts";
import { oneAnswerNote } from "../../app/features/pot/notes";
import { at, cakeOf, CLOSES, DEADLINE, OPENS, potOf, UNIT } from "./pot-fixtures";

const SOL = UNIT;

describe("a pot's page, after the fix round", () => {
  test("a figure is the payout of the entry it is worked out for: 10 SOL on an empty answer is not 10 times a 1 SOL figure", () => {
    const pot = potOf({ money: [400n * SOL, 300n * SOL, 0n] });
    const chain = at(OPENS + 100n);
    const one = R.potStandingRow(pot, 2, chain.unixTimestamp, SOL).pays;
    const ten = potQuote({ pot, chain, answer: 2, amount: 10n * SOL, name: "ETH" })!;
    // A lone winner takes the whole distributable whatever it entered: the per-SOL reading of the 1 SOL figure is false.
    expect(ten.pays).toBe(R.potStandingRow(pot, 2, chain.unixTimestamp, 10n * SOL).pays);
    expect(ten.pays).toBeLessThan(10n * one);
    expect(ten.line).toBe(`If ETH wins, your 10 SOL receives ${moneyText(ten.pays, false)} SOL as the pot stands now`);
    // The same on a crowded answer: a larger entry dilutes itself.
    const crowded = potQuote({ pot, chain, answer: 0, amount: 100n * SOL, name: "BTC" })!;
    expect(crowded.pays).toBeLessThan(100n * R.potStandingRow(pot, 0, chain.unixTimestamp, SOL).pays);
    // Anyone who joins the answer later lowers it: so no figure is called a floor.
    const later = potOf({ money: [800n * SOL, 300n * SOL, 0n] });
    expect(R.potStandingRow(later, 0, chain.unixTimestamp, SOL).pays).toBeLessThan(
      R.potStandingRow(pot, 0, chain.unixTimestamp, SOL).pays,
    );
    // The page's lines name the size and carry no "each SOL", "at least" or per-SOL rate.
    const page = potPageModel({ pot, cake: cakeOf({}), chain });
    for (const a of page.answers) expect(a.payLine).not.toMatch(/each SOL|at least|per SOL/);
    expect(page.payTip).toBe(POT_COPY.payTip);
    // No quote once entries are closed, for no amount or for an answer the pot does not have.
    expect([
      potQuote({ pot, chain: at(CLOSES), answer: 0, amount: SOL, name: "x" }),
      potQuote({ pot, chain, answer: 0, amount: 0n, name: "x" }),
      potQuote({ pot, chain, answer: 9, amount: SOL, name: "x" }),
    ]).toEqual([null, null, null]);
  });

  test("the quote weighs the entry a landing margin later, as the preparation signs it", () => {
    const pot = potOf({ money: [400n * SOL, 300n * SOL, 0n] });
    const lateInPeriod = at(CLOSES - 30n);
    const now = R.potStandingRow(pot, 0, lateInPeriod.unixTimestamp, 10n * SOL).pays;
    const quoted = potQuote({ pot, chain: lateInPeriod, answer: 0, amount: 10n * SOL, name: "BTC" })!.pays;
    // Weighed at the close's last second (the clamp), never above what a join at `now` would receive.
    expect(quoted).toBeLessThanOrEqual(now);
  });

  test("the F-07 note says what nobody-right takes: Brot's fee and the creator's share, so 89% goes back", () => {
    const paid = potOf({ money: [10_000n * SOL, 0n, 0n], fields: { origin: R.Origin.Paid } });
    expect(oneAnswerNote(paid)).toBe(POT_COPY.oneAnswer("10%", "1%"));
    expect(oneAnswerNote(paid)).toContain("Brot keeps 10% and the creator 1% of all entries and the rest goes back");
    // A house pot's creator share is Brot's: one figure.
    const house = potOf({ money: [10_000n * SOL, 0n, 0n], fields: { origin: R.Origin.House } });
    expect(oneAnswerNote(house)).toContain("Brot keeps 11% of all entries");
    // The binary's own split of this case: fee 10%, share 1%, 89% back.
    const p = potOf({ money: [10_000n * SOL, 1n * SOL, 0n], fields: { origin: R.Origin.Paid } });
    const books = R.booksOf(p).map((b) => ({ ...b, weighted: b.pool, weightedTurbo: b.turbo }));
    const snap = R.potSnapshot({
      verdict: { kind: "Decided" },
      sums: R.answerSums(books, R.answerBit(2)),
      guess: false,
      prize: p.prizeLamports,
      openingFee: p.openingFee,
      sponsorPrize: R.prizesPot(p),
      feeBps: p.feeBps,
      feeCapBps: p.feeCapBps,
      oneSidedFeeBps: p.oneSidedFeeBps,
      creatorShareBps: p.creatorShareBps,
    });
    const entries = 10_001n * SOL;
    expect([snap.mode, snap.fee, snap.share]).toEqual([R.PotSettleMode.NobodyRight, entries / 10n, entries / 100n]);
  });

  test("Paid only when payments are done and someone was paid; Settled (one answer only, nobody right) and Void by reason", () => {
    const settled = (fields: Partial<R.Pot>, status = R.Status.Settling) =>
      potPageModel({
        pot: potOf({ money: [UNIT, UNIT, 0n], status, fields: { entryCount: 4, entriesSettled: 1, ...fields } }),
        cake: cakeOf({ state: R.CakeState.Resolved, winners: 1 }),
        chain: at(DEADLINE + 1_000n),
      });
    const key = (fields: Partial<R.Pot>, status?: R.Status) => stateKeyOf(settled(fields, status).state);
    const mode = R.PotSettleMode;
    expect(key({ settleMode: mode.Split })).toBe("Paying");
    expect(key({ settleMode: mode.Split }, R.Status.Settled)).toBe("Paid");
    expect(key({ settleMode: mode.OneSided }, R.Status.Settled)).toBe("Settled");
    expect(key({ settleMode: mode.NobodyRight }, R.Status.Settled)).toBe("Settled");
    expect(settled({ settleMode: mode.Split }).stateLine).toBe("Payments are being made.");
    // OneSided and NobodyRight never say "The winners are paid.".
    const one = settled({ settleMode: mode.OneSided }, R.Status.Settled);
    const none = settled({ settleMode: mode.NobodyRight }, R.Status.Settled);
    expect([one.stateWord, none.stateWord]).toEqual(["Settled", "Settled"]);
    expect(one.stateLine).toBe("Every entry was on one answer, so each came back, less 1%.");
    // NobodyRight keeps a short tip that the opening prize comes back [PROP].
    expect(none.stateLine).toContain("the opening prize went back to whoever paid it");
    for (const s of [one, none]) expect(s.stateLine).not.toContain("winners are paid");
    // A void says its own line by reason: a house failure returns the opening fee, a cancel says it was the creator's.
    const voided = (reason: R.VoidReason) =>
      settled({ voidReason: reason, settleMode: mode.Refund }, R.Status.Settled).stateLine;
    expect(voided(R.VoidReason.MissedWindow)).toBe(POT_COPY.voided(R.VoidReason.MissedWindow));
    expect(voided(R.VoidReason.MissedWindow)).toContain("so does the opening fee");
    expect(voided(R.VoidReason.CreatorCancelled)).toBe("The creator cancelled this question before anyone entered.");
    expect(voided(R.VoidReason.CreatorCancelled)).not.toContain("Every entry comes back");
    // A refund with no void (nobody entered) is Refunded.
    expect(key({ settleMode: mode.Refund }, R.Status.Settled)).toBe("Refunded");
    expect(POT_COPY.state.Settled).toBe("Settled");
  });

  test("a lapsed review is final at its end, with the backstop's date; the page does not call it in review", () => {
    const pot = potOf({
      money: [UNIT, UNIT, 0n],
      status: R.Status.InReview,
      fields: { reviewEndsAt: DEADLINE + 43_200n },
    });
    const cake = cakeOf({ state: R.CakeState.Resolved, winners: 2 });
    const before = potPageModel({ pot, cake, chain: at(DEADLINE + 43_199n) });
    expect([before.stateWord, before.reviewLine !== null, before.backstopLine]).toEqual(["In review", true, null]);
    const after = potPageModel({ pot, cake, chain: at(DEADLINE + 43_200n) });
    expect([after.stateWord, after.reviewLine, after.state.finalSince]).toEqual([
      "Result final",
      null,
      DEADLINE + 43_200n,
    ]);
    expect(after.backstopLine).toBe(POT_COPY.backstop(R.formatUtc(DEADLINE + 43_200n + 2_592_000n)));
  });

  test("the result is named in review and in Final from the Cake's winners, the pot's own once the snapshot is taken", () => {
    const cake = cakeOf({ state: R.CakeState.Resolved, winners: 0b010 });
    const review = potPageModel({
      pot: potOf({ money: [UNIT, UNIT, 0n], status: R.Status.InReview, fields: { reviewEndsAt: DEADLINE + 43_200n } }),
      cake,
      chain: at(DEADLINE + 60n),
    });
    expect(review.answers.map((a) => [a.winner, a.leading])).toEqual([
      [false, false],
      [false, true],
      [false, false],
    ]);
    const final = potPageModel({
      pot: potOf({ money: [UNIT, UNIT, 0n], status: R.Status.InReview, fields: { finalAt: DEADLINE + 100n } }),
      cake,
      chain: at(DEADLINE + 200n),
    });
    expect(final.answers.map((a) => a.winner)).toEqual([false, true, false]);
    // A voided result names no winner.
    const voided = potPageModel({
      pot: potOf({
        money: [UNIT, UNIT, 0n],
        status: R.Status.InReview,
        fields: { finalAt: DEADLINE + 100n, voidReason: R.VoidReason.TeamHouseFailure },
      }),
      cake,
      chain: at(DEADLINE + 200n),
    });
    expect(voided.answers.some((a) => a.winner || a.leading)).toBe(false);
  });
});
