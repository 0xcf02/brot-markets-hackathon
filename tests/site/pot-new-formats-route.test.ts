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
});
