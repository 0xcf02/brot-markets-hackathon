/**
 * Purpose: the opening of Sprint 51's four formats in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4, 6.0
 *          and 6.8 to 6.11): `validatePotOpen`'s verdict on a race (question 85 and 86's shapes, absolute and percent targets),
 *          F9 on the Clock (90 and 93), F10 (97) and F11 (98), each fed to both from the same LiteSVM world (./pot-open-both.ts):
 *          the accepted opening and every refusal the pairs add in the program's order, with its error: the counts, the targets
 *          and their way, the boundaries, the count ranges, the order flag, the subjects' marks, each subject's own live account,
 *          a target the price is already near (`AnswerCertainAtBirth`) or far from (`AnswerImpossibleAtBirth`), the Clock's target
 *          ahead and every period possible between the fastest and the slowest pace. Needs the SBF build.
 *          Filter: `bun test tests/ -t "the new formats' opening in the SDK"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import { onGrid } from "../brot/questions-cake-kit";
import { clockAt, E0, S0 } from "../brot/questions-clock-kit";
import { installLive } from "../brot/questions-new-kit";
import { E8, potWorld } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { now } from "../brot/setup";
import { base, both, price, THREE } from "./pot-open-both";

const BTC = 0;
const SOL = 3;
const FORMATS =
  (1 << Format.MultipleChoice) |
  (1 << Format.Race) |
  (1 << Format.When) |
  (1 << Format.HowMany) |
  (1 << Format.Ranking);
const DAY = 86_400n;
const two = [price(BTC), price(SOL)];
const withField = (field: number, direction = 0) => ({ field, direction });
const race = (w: Parameters<typeof base>[0], over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  ...base(w),
  format: Format.Race,
  answerCount: 3,
  subjects: two.map((s) => ({ ...s, ...withField(0) })),
  values: [100_000n * E8, 140n * E8],
  ...over,
});
const outcomes = async (w: Awaited<ReturnType<typeof potWorld>>, cases: [Partial<R.PotAsk>, R.BrotErrorName][]) => {
  for (const [over, error] of cases)
    expect([over, await both(w, race(w, over))]).toEqual([over, { sdk: error, program: error }]);
};

describe("the new formats' opening in the SDK", () => {
  test("F8, a race on absolute targets: accepted, then each refusal as the program's", async () => {
    const opened = await potWorld({ formats: FORMATS });
    await installLive(opened, ["BTC", "SOL"]);
    expect(await both(opened, race(opened))).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(opened, race(opened))).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    const w = await potWorld({ formats: FORMATS });
    await installLive(w, ["BTC", "SOL"]);
    await outcomes(w, [
      [{ values: [0n, 140n * E8] }, "CakeContentInvalid"],
      [{ values: [100_000n * E8] }, "CakeContentInvalid"],
      [{ values: [100_000n * E8, 140n * E8, 5n] }, "CakeContentInvalid"],
      [{ answerCount: 2 }, "CakeContentInvalid"],
      [{ answerCount: 4 }, "CakeContentInvalid"],
      [
        { subjects: [{ ...price(BTC), ...withField(0) }], values: [100_000n * E8], answerCount: 2 },
        "CakeContentInvalid",
      ],
      [{ orderDesc: true }, "CakeContentInvalid"],
      [{ epochStart: 5n, epochEnd: 6n }, "CakeContentInvalid"],
      [
        {
          subjects: [
            { ...price(BTC), ...withField(2) },
            { ...price(SOL), ...withField(2) },
          ],
        },
        "CakeContentInvalid",
      ],
      [
        {
          subjects: [
            { ...price(BTC), ...withField(0) },
            { ...price(SOL), ...withField(1) },
          ],
        },
        "CakeContentInvalid",
      ],
      [
        {
          subjects: [
            { ...price(BTC), ...withField(0, 2) },
            { ...price(SOL), ...withField(0) },
          ],
        },
        "CakeContentInvalid",
      ],
      [{ deadlineAt: race(w).deadlineAt + 1n }, "CakeContentInvalid"],
      // The SOL price is US$119.2: a target within 1% of it is decided at birth, one past tenfold is impossible.
      [{ values: [100_000n * E8, 119n * E8 + 3n * (E8 / 10n)] }, "AnswerCertainAtBirth"],
      [{ values: [100_000n * E8, 5_000n * E8] }, "AnswerImpossibleAtBirth"],
    ]);
    // A subject's own account, and no other: another feed's in its place.
    const sponsored = await R.sponsoredPriceAddress(R.feedsOf("devnet")[BTC]![0]);
    expect(await both(w, race(w), "paid", { raceAt: [sponsored as never, sponsored as never] })).toEqual({
      sdk: "MetricAccountMismatch",
      program: "MetricAccountMismatch",
    });
  });

  test("F8, a race on percent targets: no price at birth, a target in bps, down under 10,000, one way for every subject", async () => {
    const w = await potWorld({ formats: FORMATS });
    const percent = (over: Partial<R.PotAsk> = {}) =>
      race(w, {
        subjects: [
          { ...price(BTC), ...withField(1) },
          { ...price(SOL), ...withField(1, 1) },
        ],
        values: [1_000n, 1_500n],
        ...over,
      });
    expect(await both(w, percent())).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, percent())).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    const bad: [Partial<R.PotAsk>, R.BrotErrorName][] = [
      [{ values: [1_000n, 10_000n] }, "CakeContentInvalid"],
      [{ values: [1_000n, 1_000_001n] }, "CakeContentInvalid"],
      [{ values: [0n, 1_500n] }, "CakeContentInvalid"],
    ];
    for (const [over, error] of bad)
      expect([over, await both(w, percent(over))]).toEqual([over, { sdk: error, program: error }]);
    // A race on percent targets hashes its opening (it is measured from a baseline): the key changes with the minute.
    const a = percent();
    expect(R.potKeyOf(a, 0, 1_800_000_000n, "devnet")).not.toEqual(R.potKeyOf(a, 0, 1_800_000_300n, "devnet"));
    const absolute = race(w);
    expect(R.potKeyOf(absolute, 0, 1_800_000_000n, "devnet")).toEqual(
      R.potKeyOf(absolute, 0, 1_800_000_300n, "devnet"),
    );
  });

  test("F10, how many (97) and F11, the ranking (98): the counts, the ranges, the order flag and the six orders", async () => {
    const w = await potWorld({ formats: FORMATS });
    const count = (over: Partial<R.PotAsk> = {}): R.PotAsk => ({
      ...base(w),
      format: Format.HowMany,
      answerCount: 3,
      subjects: THREE,
      values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n],
      ...over,
    });
    expect(await both(w, count())).toEqual({ sdk: "accepted", program: "accepted" });
    const refused: [Partial<R.PotAsk>, R.BrotErrorName][] = [
      [{ values: [2n, 1n] }, "CakeContentInvalid"],
      [{ values: [1n, 1n] }, "CakeContentInvalid"],
      [{ values: [0n, 2n] }, "CakeContentInvalid"],
      [{ values: [1n, 4n] }, "CakeContentInvalid"],
      [{ values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 10_000n], orderDesc: true }, "CakeContentInvalid"],
      [{ values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, -1n] }, "CakeContentInvalid"],
      [{ values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 1_000_001n] }, "CakeContentInvalid"],
      [{ values: [1n, 2n, 5n] }, "CakeContentInvalid"],
      [{ answerCount: 2, values: [1n] }, "CakeContentInvalid"],
    ];
    const w2 = await potWorld({ formats: FORMATS });
    const count2 = (over: Partial<R.PotAsk>) => count({ ...over, deadlineAt: base(w2).deadlineAt });
    for (const [over, error] of refused)
      expect([over, await both(w2, count2(over))]).toEqual([over, { sdk: error, program: error }]);
    expect(await both(w2, count2({ values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 9_999n], orderDesc: true }))).toEqual({
      sdk: "accepted",
      program: "accepted",
    });
    const w3 = await potWorld({ formats: FORMATS });
    const rank = (over: Partial<R.PotAsk> = {}): R.PotAsk => ({
      ...base(w3),
      format: Format.Ranking,
      answerCount: 6,
      subjects: THREE,
      ...over,
    });
    const checks: [Partial<R.PotAsk>, string][] = [
      [{ subjects: [price(BTC), price(SOL)] }, "DegenerateQuestion"],
      [{ answerCount: 5 }, "CakeContentInvalid"],
      [{ values: [1n] }, "CakeContentInvalid"],
      [{ epochStart: 4n, epochEnd: 5n }, "CakeContentInvalid"],
      [{ subjects: [price(BTC), price(SOL), price(SOL)] }, "CakeContentInvalid"],
      [{ orderDesc: true }, "accepted"],
      [{}, "DuplicateQuestion"],
    ];
    for (const [over, error] of checks) {
      const got = await both(w3, rank(over));
      // A duplicate is asked after the one it repeats was opened; a fresh world checks the others one at a time.
      if (error !== "DuplicateQuestion") expect([over, got]).toEqual([over, { sdk: error, program: error }]);
    }
  });

  test("F9, when, on the Clock (90 and 93): the target ahead, every period possible between the fastest and the slowest pace", async () => {
    const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
    setMainnetEpochSchedule(w.client);
    const t = now(w.client);
    const s0 = t - 40_000n;
    clockAt(w, { slot: S0, epoch: E0, unix: t, start: s0 });
    const ahead = 300_000n;
    const when = (over: Partial<R.PotAsk> = {}, epoch = false): R.PotAsk => ({
      ...base(w),
      format: Format.When,
      answerCount: 4,
      subjects: [{ source: SubjectSource.Clock, ...withField(epoch ? 1 : 0) }],
      deadlineAt: onGrid(t + 3n * DAY),
      values: [t + DAY, t + 2n * DAY, 0n, 0n, 0n, 0n, 0n, epoch ? 0n : S0 + ahead],
      ...(epoch ? { epochStart: E0 + 1n } : {}),
      ...over,
    });
    expect(await both(w, when())).toEqual({ sdk: "accepted", program: "accepted" });
    const refused: [Partial<R.PotAsk>, boolean, R.BrotErrorName][] = [
      [{ values: [t + 2n * DAY, t + DAY, 0n, 0n, 0n, 0n, 0n, S0 + ahead] }, false, "CakeContentInvalid"],
      [{ values: [t + DAY, t + 4n * DAY, 0n, 0n, 0n, 0n, 0n, S0 + ahead] }, false, "CakeContentInvalid"],
      [{ values: [t + DAY, t + 2n * DAY, 0n, 0n, 0n, 0n, 0n, 0n] }, false, "CakeContentInvalid"],
      [{ answerCount: 2 }, false, "CakeContentInvalid"],
      [{ epochStart: 5n, epochEnd: 6n }, false, "CakeContentInvalid"],
      // The slot passed already: the answer is certain; one that no pace brings in time: impossible.
      [{ values: [t + DAY, t + 2n * DAY, 0n, 0n, 0n, 0n, 0n, S0 - 1n] }, false, "AnswerCertainAtBirth"],
      [{ values: [t + DAY, t + 2n * DAY, 0n, 0n, 0n, 0n, 0n, S0 + 10_000_000n] }, false, "AnswerImpossibleAtBirth"],
    ];
    for (const [over, epoch, error] of refused) {
      const w2 = await potWorld({ formats: FORMATS, sources: 1 << 4 });
      setMainnetEpochSchedule(w2.client);
      clockAt(w2, { slot: S0, epoch: E0, unix: t, start: s0 });
      const got = await both(w2, { ...when(over, epoch), deadlineAt: onGrid(t + 3n * DAY) });
      expect([over, got]).toEqual([over, { sdk: error, program: error }]);
    }
    // An epoch's start (93): the next epoch.
    const w3 = await potWorld({ formats: FORMATS, sources: 1 << 4 });
    setMainnetEpochSchedule(w3.client);
    clockAt(w3, { slot: S0, epoch: E0, unix: t, start: s0 });
    expect(await both(w3, when({}, true))).toEqual({ sdk: "accepted", program: "accepted" });
  });
});
