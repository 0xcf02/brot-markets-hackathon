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

describe("the new formats' words", () => {
  test("a race: its absolute targets, and a percent race by section 14's words", () => {
    const abs = cakeOfNew({
      format: R.Format.Race,
      symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
      answers: 3,
      targets: [100_000n * E8, 140n * E8],
    });
    expect(nameOf(abs)).toEqual(["BTC", "SOL", "None"]);
    expect(questionOf(abs, nameOf(abs))).toBe(
      `Which gets there first by ${R.formatUtc(DEADLINE)}: BTC at or above US$100,000 or SOL at or above US$140, or none?`,
    );
    const up = cakeOfNew({
      format: R.Format.Race,
      symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD", "Crypto.ETH/USD"],
      answers: 4,
      field: 1,
      targets: [1_000n, 1_000n, 1_000n],
    });
    expect(questionOf(up, nameOf(up))).toBe(
      `Who rises 10% first by ${R.formatUtc(DEADLINE)}: BTC, SOL or ETH, or none?`,
    );
    const down = cakeOfNew({
      format: R.Format.Race,
      symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
      answers: 3,
      field: 1,
      directions: [1, 1],
      targets: [1_050n, 1_050n],
    });
    expect(questionOf(down, nameOf(down))).toContain("Who falls 10.5% first by");
    // Mixed ways fall back to each subject's own phrase.
    const mixed = cakeOfNew({
      format: R.Format.Race,
      symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
      answers: 3,
      field: 1,
      directions: [0, 1],
      targets: [1_000n, 500n],
    });
    expect(questionOf(mixed, nameOf(mixed))).toContain("BTC up 10% or SOL down 5%");
    expect(POT_COPY.kindOf(R.Format.Race)).toBe("Which gets there first");
  });

  test("when: periods said as dates, an epoch's day, never a calendar week", () => {
    const edges = [OPENS + 86_400n, OPENS + 2n * 86_400n];
    const slot = cakeOfNew({
      format: R.Format.When,
      symbols: ["Crypto.SOL/USD"],
      clock: true,
      answers: 4,
      bounds: edges,
      threshold: 530_000_000n,
    });
    // The test's boundaries are not at midnight UTC: each is said with its time, to the second the program uses.
    const t = (x: bigint) => R.instantText(x, false);
    expect(nameOf(slot)).toEqual([
      `Before ${t(edges[0]!)}`,
      `${t(edges[0]!)} to ${t(edges[1]!)}`,
      `${t(edges[1]!)} to ${t(DEADLINE)}`,
      `Not by ${t(DEADLINE)}`,
    ]);
    expect(questionOf(slot, nameOf(slot))).toBe(
      `In which period does the network pass slot 530,000,000: before ${t(edges[0]!)}, ${t(edges[0]!)} to ${t(edges[1]!)}, ${t(edges[1]!)} to ${t(DEADLINE)} or not by ${t(DEADLINE)}?`,
    );
    // Boundaries at 00:00 UTC on days of their own are said as dates.
    const midnight = [1_800_144_000n, 1_800_316_800n];
    const days = cakeOfNew({
      format: R.Format.When,
      symbols: ["Crypto.SOL/USD"],
      clock: true,
      answers: 4,
      bounds: midnight,
      threshold: 530_000_000n,
    });
    const dated = { ...days, content: { ...days.content, deadlineAt: 1_800_403_200n } };
    expect(nameOf(dated)).toEqual([
      "Before 2027-01-17",
      "2027-01-17 to 2027-01-19",
      "2027-01-19 to 2027-01-20",
      "Not by 2027-01-20",
    ]);
    const epoch = cakeOfNew({
      format: R.Format.When,
      symbols: ["Crypto.SOL/USD"],
      clock: true,
      field: 1,
      answers: 3,
      bounds: [edges[0]!],
      epochStart: 1_124n,
    });
    // Periods told with their times are instants, not days: the question does not ask for a day.
    expect(questionOf(epoch, nameOf(epoch))).toContain("In which period does epoch 1124 start:");
    const epochDays = {
      ...epoch,
      content: { ...epoch.content, bounds: [...midnight, 0n, 0n, 0n, 0n, 0n].slice(0, 7) },
    };
    expect(questionOf(epochDays, ["Before 2027-01-17", "2027-01-17 to 2027-01-18", "Not by 2027-01-18"])).toContain(
      "On which day does epoch 1124 start:",
    );
    // Notes: the period rule and the Clock's own sentence; no week anywhere.
    const page = potPageModel({
      pot: potOf({ money: [0n, 0n, 0n, 0n] }),
      cake: slot,
      chain: at(OPENS + 100n),
    });
    expect(page.notes).toContain(POT_COPY.periodRule);
    expect(page.notes).toContain(POT_COPY.paceNote);
    expect(page.measuredLine).toBeNull();
    const said = JSON.stringify([page, nameOf(slot)], (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(said).not.toMatch(/week/i);
  });

  test("how many: the minimum change printed (0% by default), an equal end does not count; and the ranking's six orders", () => {
    const symbols = ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD", "Crypto.SOL/USD", "Crypto.ETH/USD"];
    const count = cakeOfNew({ format: R.Format.HowMany, symbols, answers: 3, bounds: [2n, 4n] });
    const labels = (cake: R.Cake) => nameOf(cake);
    expect(labels(count)).toEqual(["0 or 1", "2 or 3", "4 or 5"]);
    expect(questionOf(count, labels(count))).toBe(
      `How many of SOL, ETH, BTC, SOL and ETH end ${R.formatUtc(DEADLINE)} higher than at the opening: 0 or 1, 2 or 3, or 4 or 5?`,
    );
    const m = cakeOfNew({
      format: R.Format.HowMany,
      symbols,
      answers: 3,
      bounds: [2n, 4n],
      threshold: 500n,
      orderDesc: true,
    });
    // [ORCH under delegation 2026-11-26] the program counts a change strictly past M: "by more than 5%", never "by at least".
    expect(questionOf(m, labels(m))).toContain("lower than at the opening by more than 5%: 0 or 1, 2 or 3, or 4 or 5?");
    expect(questionOf(m, labels(m))).not.toContain("at least");
    expect(questionOf(count, labels(count))).not.toContain("at least");
    const page = potPageModel({ pot: potOf({ money: [0n, 0n, 0n] }), cake: count, chain: at(OPENS + 100n) });
    expect(page.notes).toContain("A price that ends equal does not count.");
    expect(page.measuredLine).toBe(`From the opening (${R.formatUtc(OPENS)}) to ${R.formatUtc(DEADLINE).slice(0, 10)}`);
    const three = ["Crypto.SOL/USD", "Crypto.ETH/USD", "Crypto.BTC/USD"];
    const rank = cakeOfNew({ format: R.Format.Ranking, symbols: three, answers: 6 });
    const orders = nameOf(rank);
    expect(orders).toHaveLength(6);
    expect(new Set(orders).size).toBe(6);
    expect(orders[3]).toBe("ETH, then BTC, then SOL");
    expect(questionOf(rank, orders)).toBe(`The order of SOL, ETH and BTC by their change to ${R.formatUtc(DEADLINE)}.`);
    const ranked = potPageModel({ pot: potOf({ money: Array(6).fill(0n) }), cake: rank, chain: at(OPENS + 100n) });
    expect(ranked.answers.map((a) => a.name)).toEqual(orders);
    expect(ranked.notes).toContain("Each answer lists the three from the highest change to the lowest.");
    expect(
      potPageModel({
        pot: potOf({ money: Array(6).fill(0n) }),
        cake: { ...rank, content: { ...rank.content, orderDesc: true } },
        chain: at(OPENS + 100n),
      }).notes,
    ).toContain("Each answer lists the three from the lowest change to the highest.");
  });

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

  test("the route names the same answers, and a closed page tells each format from its route", () => {
    const sol = fixtureNames.subjects[0]!.key;
    const eth = fixtureNames.subjects[1]!.key;
    const btc = fixtureNames.subjects[2]!.key;
    const subjects = [sol, eth, btc].map((key) => ({ source: "PythPrice", field: 0, key, group: 0 }));
    const route = (more: Record<string, unknown>) =>
      PotAnswerSchema.parse({
        ...summary({ phase: "closed", settle_mode: "Split", winners: [3], closed_at: "1800650000" }),
        as_of_slot: "1",
        chain_time: "1800700000",
        ...more,
      });
    const ranking = route({
      pools: ["1", "2", "3", "4", "5", "6"],
      names: {
        format: "Ranking",
        answer_count: 6,
        deadline_at: "1800600000",
        subjects,
        order_desc: false,
        unit: null,
        exponent: null,
        epochs: null,
        answers: [
          [0, 1, 2],
          [0, 2, 1],
          [1, 0, 2],
          [1, 2, 0],
          [2, 0, 1],
          [2, 1, 0],
        ].map((order, index) => ({ index, kind: "order", order })),
      },
    });
    expect(answerNames(ranking.names, 6)[3]).toBe("ETH, then BTC, then SOL");
    const page = closedPotModel(ranking, 1_800_700_000n);
    expect(page.kind).toBe("Ranking");
    expect(page.question).toBe(`The order of SOL, ETH and BTC by their change to ${R.formatUtc(1_800_600_000n)}.`);
    expect(page.answers.filter((a) => a.winner).map((a) => a.name)).toEqual(["ETH, then BTC, then SOL"]);
    const count = route({
      pools: ["1", "2", "3"],
      names: {
        format: "HowMany",
        answer_count: 3,
        deadline_at: "1800600000",
        subjects: [...subjects, ...subjects.slice(0, 2)],
        order_desc: false,
        unit: null,
        exponent: null,
        epochs: null,
        answers: [
          { index: 0, kind: "range", low: null, high: "2" },
          { index: 1, kind: "range", low: "2", high: "4" },
          { index: 2, kind: "range", low: "4", high: null },
        ],
      },
      view: { kind: "count", direction: "higher", threshold_bps: 250, range_edges: ["2", "4"], subjects: [], count: 3 },
    });
    expect(answerNames(count.names, 3)).toEqual(["0 or 1", "2 or 3", "4 or 5"]);
    expect(closedPotModel(count, 1_800_700_000n).question).toContain("higher than at the opening by more than 2.5%");
    const when = route({
      pools: ["1", "2", "3"],
      names: {
        format: "When",
        answer_count: 3,
        deadline_at: "1800600000",
        subjects: [{ source: "Clock", field: 0, key: null, group: 0 }],
        order_desc: null,
        unit: null,
        exponent: null,
        epochs: null,
        answers: [
          { index: 0, kind: "range", low: null, high: "1800100000" },
          { index: 1, kind: "range", low: "1800100000", high: "1800600000" },
          { index: 2, kind: "none" },
        ],
      },
      view: { kind: "when", target: { kind: "slot", value: "530000000" }, boundaries: ["1800100000"], crossing: null },
    });
    // Neither boundary is at midnight UTC: said with their times.
    const t = (x: bigint) => R.instantText(x, false);
    expect(answerNames(when.names, 3)).toEqual([
      `Before ${t(1_800_100_000n)}`,
      `${t(1_800_100_000n)} to ${t(1_800_600_000n)}`,
      `Not by ${t(1_800_600_000n)}`,
    ]);
    expect(closedPotModel(when, 1_800_700_000n).question).toContain(
      "In which period does the network pass slot 530,000,000",
    );
    const raceRoute = route({
      pools: ["1", "2", "0"],
      names: {
        format: "Race",
        answer_count: 3,
        deadline_at: "1800600000",
        subjects: [subjects[2]!, subjects[0]!],
        order_desc: null,
        unit: null,
        exponent: -8,
        epochs: null,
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
          {
            subject: 0,
            direction: "up",
            target: { kind: "percent", value: "1000", price: null },
            touch: null,
            replaced: [],
          },
          {
            subject: 1,
            direction: "up",
            target: { kind: "percent", value: "1000", price: null },
            touch: null,
            replaced: [],
          },
        ],
      },
    });
    expect(closedPotModel(raceRoute, 1_800_700_000n).question).toContain("Who rises 10% first by");
    // An odd view is null, not an error; a page that has none still names its question from its names.
    expect(PotAnswerSchema.parse({ ...raceRoute, view: { kind: "race", subjects: "odd" } }).view).toMatchObject({
      kind: "race",
      subjects: [],
    });
    expect(PotAnswerSchema.parse({ ...raceRoute, view: { kind: "nope" } }).view).toBeNull();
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
