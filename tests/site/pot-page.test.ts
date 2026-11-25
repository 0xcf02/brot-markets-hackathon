/**
 * Purpose: what a pot's page says (`potPageModel`, QUESTION-FORMATS-SPEC 1.0.5 sections 7.2, 7.7 and 14; Sprint 50): every
 *          answer in the question's own order with equal prominence, an empty one with section 14's sentence and what each
 *          unit would receive; "Join <answer>" only while entries are open; the F-07 note only while every entry sits on one
 *          answer; the "falls most" note only on that question; the time weight's two sentences from the knee on; the state's
 *          words from Open to Paid, Void and Refunded; the tied answers; the wallet's several answers; the demonstration's
 *          sentence; and no forbidden word anywhere in the copy. Needs no binary. Filter: `bun test tests/ -t "a pot's page"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { POT_COPY } from "../../app/features/pot/copy";
import { moneyText, potPageModel } from "../../app/features/pot/model";
import { at, cakeOf, CLOSES, DEADLINE, OPENS, potOf, UNIT } from "./pot-fixtures";

describe("a pot's page", () => {
  test("every answer in the question's order, never sorted or hidden by money; an empty one with section 14's sentence", () => {
    const pot = potOf({ money: [1n * UNIT, 900n * UNIT, 0n] });
    const page = potPageModel({ pot, cake: cakeOf({}), chain: at(OPENS + 10n) });
    expect(page.answers.map((a) => a.name)).toEqual(["BTC", "SOL", "ETH"]);
    expect(page.answers.map((a) => a.moneyText)).toEqual(["1", "900", "0"]);
    expect(page.answers.map((a) => a.percent)).toEqual([0, 99, 0]);
    expect(page.answers.map((a) => a.empty)).toEqual([false, false, true]);
    expect(page.answers.map((a) => a.join)).toEqual(["Join BTC", "Join SOL", "Join ETH"]);
    // The empty answer's sentence is section 14's with what a lone SOL receives; the others say at least.
    expect(page.answers[2]!.payLine).toMatch(/^No one on this answer yet: if it wins, each SOL receives [\d.]+ SOL$/);
    expect(page.answers[0]!.payLine).toMatch(/^If it wins, each SOL entered now receives at least [\d.]+$/);
    expect(page.standing).toBe("901 SOL entered so far, on 2 of 3 answers");
    expect(page.kind).toBe("Multiple choice");
    expect(page.question).toMatch(/^Which rises most by .+: BTC, SOL or ETH\?$/);
    const falls = potPageModel({ pot, cake: cakeOf({ orderDesc: true }), chain: at(OPENS + 10n) });
    expect(falls.question).toMatch(/^Which falls most by /);
    expect(page.demo).toBe(false);
  });

  test("Join <answer> and the pay lines only while entries are open: closed, in review and final show none", () => {
    const cake = cakeOf({});
    const closed = potPageModel({ pot: potOf({ money: [UNIT, UNIT, 0n] }), cake, chain: at(CLOSES) });
    expect([closed.state.state, closed.stateWord]).toEqual(["Closed", "Entries closed"]);
    expect(closed.answers.every((a) => a.join === null && a.payLine === null)).toBe(true);
    expect(closed.weightLines).toEqual([]);
    const review = potPageModel({
      pot: potOf({ money: [UNIT, UNIT, 0n], status: R.Status.InReview, fields: { reviewEndsAt: DEADLINE + 43_200n } }),
      cake: cakeOf({ state: R.CakeState.Resolved, winners: 2 }),
      chain: at(DEADLINE + 60n),
    });
    expect([review.state.state, review.stateWord, review.stateLine]).toEqual([
      "InReview",
      "In review",
      POT_COPY.stateLine.InReview,
    ]);
    const final = potPageModel({
      pot: potOf({ money: [UNIT, UNIT, 0n], status: R.Status.InReview, fields: { finalAt: DEADLINE + 100n } }),
      cake: cakeOf({ state: R.CakeState.Resolved, winners: 2 }),
      chain: at(DEADLINE + 200n),
    });
    expect([final.state.state, final.stateWord, final.stateLine]).toEqual([
      "Final",
      "Result final",
      "The result is final. Payments follow.",
    ]);
  });

  test("the F-07 note shows while every entry sits on one answer, and the falls-most note only on that question", () => {
    const cake = cakeOf({});
    const one = potPageModel({ pot: potOf({ money: [10_000n * UNIT, 0n, 0n] }), cake, chain: at(OPENS + 5n) });
    expect(one.notes[0]).toBe(POT_COPY.oneAnswer("10%"));
    expect(one.notes[0]).toContain("nobody is right");
    const many = potPageModel({ pot: potOf({ money: [UNIT, UNIT, 0n] }), cake, chain: at(OPENS + 5n) });
    expect(many.notes).toEqual([POT_COPY.prizeBack]);
    const none = potPageModel({ pot: potOf({ money: [0n, 0n, 0n] }), cake, chain: at(OPENS + 5n) });
    expect(none.notes).toEqual([POT_COPY.prizeBack]);
    const falls = potPageModel({
      pot: potOf({ money: [UNIT, UNIT, 0n] }),
      cake: cakeOf({ orderDesc: true }),
      chain: at(OPENS + 5n),
    });
    expect(falls.notes).toEqual(["The smallest change, which can be a rise", POT_COPY.prizeBack]);
    expect(R.SITE_WORDS.fallsMost.en).toBe("The smallest change, which can be a rise");
  });

  test("the time weight: one sentence while the weight is full, two once it falls", () => {
    const pot = potOf({ money: [UNIT, UNIT, 0n] });
    const early = potPageModel({ pot, cake: cakeOf({}), chain: at(OPENS + 100n) });
    expect(early.weightLines).toEqual(["The earlier you join, the more each SOL receives."]);
    const late = potPageModel({ pot, cake: cakeOf({}), chain: at(CLOSES - 100n) });
    expect(late.weightLines[0]).toBe("The earlier you join, the more each SOL receives.");
    expect(late.weightLines[1]).toMatch(
      /^Joining now, each SOL counts as 0\.0\d SOL: even if you are right, you may get back less than you put in$/,
    );
  });

  test("Paid, Void and Refunded, the tied answers, and the progress of the payments", () => {
    const settled = (fields: Partial<R.Pot>, winners: number) =>
      potPageModel({
        pot: potOf({
          money: [UNIT, UNIT, 0n],
          status: R.Status.Settling,
          fields: { winners, settleMode: R.PotSettleMode.Split, entryCount: 4, entriesSettled: 1, ...fields },
        }),
        cake: cakeOf({ state: R.CakeState.Resolved, winners }),
        chain: at(DEADLINE + 1_000n),
      });
    const paid = settled({}, 0b011);
    expect([paid.stateWord, paid.tied, paid.progress]).toEqual(["Paid", true, "1 of 4 entries paid"]);
    expect(paid.answers.map((a) => a.winner)).toEqual([true, true, false]);
    expect(POT_COPY.tied).toBe("The tied answers win");
    const one = settled({}, 0b010);
    expect([one.tied, one.answers.map((a) => a.winner)]).toEqual([false, [false, true, false]]);
    const voided = settled({ voidReason: R.VoidReason.MissedWindow, settleMode: R.PotSettleMode.Refund }, 0);
    expect([voided.stateWord, voided.stateLine]).toEqual(["Void", "This question was voided. Every entry comes back."]);
    expect(POT_COPY.voided(R.VoidReason.MissedWindow)).toContain("technical failure");
    expect(POT_COPY.voided(R.VoidReason.UnreadableAccount)).not.toContain("opening fee");
    const refunded = settled({ settleMode: R.PotSettleMode.Refund }, 0);
    expect(refunded.stateWord).toBe("Refunded");
  });

  test("a wallet on several answers, the demonstration's sentence, and the units of a USDC pot", () => {
    const pot = potOf({ money: [UNIT, UNIT, 0n] });
    const entry = (answer: number, amount: bigint) => ({ answer, amount }) as R.PotEntry;
    const page = potPageModel({
      pot,
      cake: cakeOf({}),
      chain: at(OPENS + 1n),
      entries: [entry(0, 2n * UNIT), entry(2, UNIT)],
    });
    expect(page.mineLine).toBe("You are on 2 answers: BTC, ETH.");
    expect(page.answers.map((a) => a.mine)).toEqual([2n * UNIT, null, UNIT]);
    const one = potPageModel({ pot, cake: cakeOf({}), chain: at(OPENS + 1n), entries: [entry(1, UNIT)] });
    expect(one.mineLine).toBe("You are on SOL.");
    const demo = potPageModel({ pot, cake: cakeOf({ flags: 1 }), chain: at(OPENS + 1n) });
    expect(demo.demo).toBe(R.cakeIsDemo(cakeOf({ flags: 1 })));
    expect(POT_COPY.demo).toBe("Demo: Brot controls this account");
    const usdc = potPageModel({
      pot: potOf({ money: [25_000_000n, 0n, 0n], currency: R.Currency.Usdc }),
      cake: cakeOf({}),
      chain: at(OPENS + 1n),
    });
    expect(usdc.usdc).toBe(true);
    expect(usdc.standing).toBe("25 USDC entered so far, on 1 of 3 answers");
    expect(usdc.answers[1]!.payLine).toMatch(/each USDC receives [\d.]+ USDC$/);
    expect(moneyText(1_500_000n, true)).toBe("1.5");
    expect(moneyText(0n, false)).toBe("0");
  });

  test("the effective entry close: the clock's time, and the lock's where the question reads the Clock", () => {
    const pot = potOf({ money: [UNIT, UNIT, 0n] });
    const prices = potPageModel({ pot, cake: cakeOf({}), chain: at(OPENS + 1n) });
    expect(prices.closeLine).toMatch(/^Entries close: [^,]+$/);
    const base = cakeOf({});
    const clock = { ...base, subjects: base.subjects.map((s) => ({ ...s, source: R.SubjectSource.Clock })) };
    const locked = potPageModel({ pot, cake: clock, chain: at(OPENS + 1n) });
    expect(locked.closeLine).toMatch(/^Entries close: .+, or when the question locks, if that comes first$/);
  });

  test("ranges are named by their bounds, in the question's order", () => {
    const e8 = 100_000_000n;
    const cake = cakeOf({
      format: R.Format.Ranges,
      symbols: ["Crypto.SOL/USD"],
      answers: 3,
      bounds: [60n * e8, 70n * e8],
    });
    const page = potPageModel({ pot: potOf({ money: [0n, 0n, 0n] }), cake, chain: at(OPENS + 1n) });
    expect(page.answers.map((a) => a.name)).toEqual(["Below US$60", "US$60 to under US$70", "US$70 or more"]);
    expect(page.kind).toBe("Ranges");
    expect(page.question).toMatch(
      /^Where does SOL close on .+: Below US\$60, US\$60 to under US\$70 or US\$70 or more\?$/,
    );
  });

  test("no forbidden word anywhere in the copy, and no line names Brot as the cause of a void", () => {
    const words = /\b(market|markets|bet|bets|devnet|long|short|odds|race|over\/under|dead heat)\b/i;
    const texts: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") texts.push(v);
      else if (typeof v === "function") {
        for (const sample of [
          () => (v as (...a: unknown[]) => unknown)("X", "Y", 1, true),
          () => (v as (...a: unknown[]) => unknown)(R.VoidReason.MissedWindow),
        ])
          try {
            const out = sample();
            if (typeof out === "string") texts.push(out);
          } catch {
            // a template that wants other arguments is covered where it is used
          }
      } else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(POT_COPY);
    expect(texts.length).toBeGreaterThan(30);
    for (const text of texts) expect([text, words.test(text)]).toEqual([text, false]);
    for (const reason of [R.VoidReason.MissedWindow, R.VoidReason.StaleFeed, R.VoidReason.TeamHouseFailure])
      expect(POT_COPY.voided(reason)).not.toMatch(/Brot/);
  });
});
