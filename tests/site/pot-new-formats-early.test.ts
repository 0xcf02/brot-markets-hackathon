/**
 * Purpose: the site's words for Sprint 51's four formats, hidden behind their bits (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to
 *          6.11 and 14): the question of a race ("Which gets there first"; a percent race "Who rises 10% first" and "Who falls 10%
 *          first", the percent from the question), of when (periods said as dates, never a calendar week), of how many (the minimum
 *          change M always printed, 0% by default, and "ends equal does not count") and of a ranking (the six orders, each an answer
 *          of equal prominence); the same names from the Cake and from the read API's route; a race decided early (its book closed
 *          before the deadline, the review running: "decided early, paying after the review") on the page and on the lists; the
 *          measured period; the house demonstration's sentence; no word the brand bars; nothing shown or read while the format's bit
 *          is off. Needs no binary.
 *          Filter: `bun test tests/ -t "the new formats' words"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { PotAnswerSchema, PotSummarySchema } from "@brot/sdk/schemas";

import { potFormatsOn, potItemShown } from "../../app/features/pot/gate";
import { answerNames, cardOf } from "../../app/features/pot/list-model";
import { closedPotModel } from "../../app/features/pot/closed-model";
import { potPageModel } from "../../app/features/pot/model";
import { questionOf } from "../../app/features/pot/question-line";
import { POT_COPY } from "../../app/features/pot/copy";
import { potOf, at, DEADLINE, OPENS } from "./pot-fixtures";
import { cakeOfNew } from "./pot-new-fixtures";
import * as P from "../brot/program";
import { potWorld } from "../brot/questions-pot-kit";
import { names as fixtureNames, summary } from "./pot-list-fixtures";

const E8 = 100_000_000n;
const BARRED = /\b(race|bet|devnet|long|short|odds|over\/under|dead heat|market)\b/i;

const nameOf = (cake: R.Cake) => R.potAnswerNames(cake) ?? [];

describe("the new formats' words (continued)", () => {
  test("a race decided early: its book closed before the deadline and the review runs; a later book, a void and an open book are not", () => {
    const race = (bookClosesAt: bigint) =>
      cakeOfNew({
        format: R.Format.Race,
        symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
        answers: 3,
        targets: [100_000n * E8, 140n * E8],
        state: R.CakeState.Resolved,
        bookClosesAt,
      });
    const inReview = potOf({
      money: [1n, 2n, 0n],
      status: R.Status.InReview,
      fields: { reviewEndsAt: DEADLINE + 1_000n, finalAt: 0n },
    });
    const early = potPageModel({ pot: inReview, cake: race(DEADLINE - 3_600n), chain: at(DEADLINE - 1_800n) });
    expect([early.state.decidedEarly, early.stateLine]).toEqual([true, POT_COPY.decidedEarly]);
    expect(POT_COPY.decidedEarly).toContain("It can be confirmed or contested before it is final.");
    // A contested review shows the contest's line, never the promise; a final one its own.
    const contested = potOf({
      ...{ money: [1n, 2n, 0n] },
      status: R.Status.Contested,
      fields: { reviewEndsAt: DEADLINE + 1_000n },
    });
    const argued = potPageModel({ pot: contested, cake: race(DEADLINE - 3_600n), chain: at(DEADLINE - 1_800n) });
    expect([argued.state.decidedEarly, argued.stateLine]).toEqual([false, POT_COPY.contested]);
    const finalPot = potOf({
      money: [1n, 2n, 0n],
      status: R.Status.InReview,
      fields: { reviewEndsAt: DEADLINE + 1_000n, finalAt: DEADLINE },
    });
    const done = potPageModel({ pot: finalPot, cake: race(DEADLINE - 3_600n), chain: at(DEADLINE + 10n) });
    expect([done.state.decidedEarly, done.stateLine]).toEqual([false, POT_COPY.stateLine.Final]);
    const late = potPageModel({ pot: inReview, cake: race(DEADLINE + 3_600n), chain: at(DEADLINE - 1_800n) });
    expect([late.state.decidedEarly, late.stateLine]).toEqual([false, POT_COPY.stateLine.InReview]);
    const unopened = potPageModel({ pot: inReview, cake: race(0n), chain: at(DEADLINE - 1_800n) });
    expect(unopened.state.decidedEarly).toBe(false);
    const voided = potOf({
      money: [1n, 2n, 0n],
      status: R.Status.Settled,
      fields: { voidReason: R.VoidReason.MissedWindow },
    });
    expect(potPageModel({ pot: voided, cake: race(DEADLINE - 3_600n), chain: at(DEADLINE) }).state.decidedEarly).toBe(
      false,
    );
    // A list card, from what the list serves: the result's time before the deadline, the review running.
    const names = { ...fixtureNames, format: "Race", answer_count: 4 };
    const listed = (more: Record<string, unknown>) =>
      cardOf(
        PotSummarySchema.parse(
          summary({ names, phase: "in_review", resolved_at: "1800400000", deadline_at: "1800600000", ...more }),
        ),
        1_800_500_000n,
      );
    expect(listed({}).early).toBe(true);
    expect(listed({ resolved_at: "1800600001" }).early).toBe(false);
    expect(listed({ phase: "open", resolved_at: null }).early).toBe(false);
    expect(listed({ void_reason: "MissedWindow" }).early).toBe(false);
    expect(listed({ names: { ...fixtureNames, format: "MultipleChoice" } }).early).toBe(false);
  });

  test("no sentence of the four formats uses a barred word, and each is hidden while its bit is off", async () => {
    const symbols = ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"];
    const cakes = [
      cakeOfNew({ format: R.Format.Race, symbols: symbols.slice(0, 2), answers: 3, targets: [100n * E8, 5n * E8] }),
      cakeOfNew({
        format: R.Format.When,
        symbols: [symbols[0]!],
        clock: true,
        answers: 3,
        bounds: [OPENS + 1n],
        threshold: 7n,
      }),
      cakeOfNew({ format: R.Format.HowMany, symbols, answers: 3, bounds: [1n, 2n] }),
      cakeOfNew({ format: R.Format.Ranking, symbols, answers: 6 }),
    ];
    const text: string[] = [];
    for (const cake of cakes) {
      const page = potPageModel({
        pot: potOf({ money: Array(cake.answerCount).fill(0n) }),
        cake,
        chain: at(OPENS + 10n),
      });
      text.push(
        page.question,
        page.kind,
        page.stateLine,
        ...page.notes,
        ...page.answers.flatMap((a) => [a.name, a.payLine ?? ""]),
      );
    }
    text.push(
      POT_COPY.decidedEarly,
      POT_COPY.raceRule,
      POT_COPY.periodRule,
      POT_COPY.equalRule,
      POT_COPY.rankRule(true),
    );
    for (const line of text) expect([line, BARRED.test(line)]).toEqual([line, false]);
    // The gate: a format's own bit opens its pots (named by format), and only it; nothing without the config.
    expect([
      potFormatsOn(null),
      potItemShown(null, { format: "Race", subjects: [{ source: "PythPrice" }] }, "anyone"),
    ]).toEqual([[], false]);
    const bits = [R.Format.Race, R.Format.When, R.Format.HowMany, R.Format.Ranking];
    const source = (format: string) => (format === "When" ? "Clock" : "PythPrice");
    for (const on of bits) {
      const w = await potWorld({
        formats: (1 << R.Format.MultipleChoice) | (1 << on),
        sources: 1 << R.SubjectSource.Clock,
      });
      const account = w.client.svm.getAccount(await P.configPda());
      if (!account.exists) throw new Error("no config");
      const config = R.decodeGlobalConfig({ owner: account.programAddress, data: new Uint8Array(account.data) });
      expect(potFormatsOn(config)).toEqual([R.Format.MultipleChoice, on]);
      for (const format of bits) {
        const name = R.Format[format]!;
        expect([name, potItemShown(config, { format: name, subjects: [{ source: source(name) }] }, "anyone")]).toEqual([
          name,
          format === on,
        ]);
      }
    }
  });
});
