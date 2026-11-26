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

describe("the new formats' opening in the SDK (continued)", () => {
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
