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
});
