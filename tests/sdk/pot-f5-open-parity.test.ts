/**
 * Purpose: F5's opening in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.0 and 6.5; Sprint 50):
 *          `validatePotOpen`'s verdict on a ranges question on a price (question 71) and on the Clock (question 76), each fed to
 *          both from the same LiteSVM world (./pot-open-both.ts): the accepted opening, and every refusal the pair adds in the
 *          program's order, with its error: the bounds (strictly increasing, above zero, two to seven, the rest zero), no order,
 *          epochs only on the Clock and canonical (E, E + 1), one subject, the live account the feed's own and fresh, every bound
 *          within tenfold of the live price, E the next epoch, the deadline inside E + 1's window at the measured pace, the
 *          bounds in (200, 1,000] ms. Needs the SBF build. Filter: `bun test tests/ -t "F5's opening in the SDK"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import * as P from "../brot/program";
import { onGrid } from "../brot/questions-cake-kit";
import { clockAt, E0, firstSlot } from "../brot/questions-clock-kit";
import { E8, potWorld } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { now, setPriceAccount } from "../brot/setup";
import { base, both, price } from "./pot-open-both";

const SOL = R.feedsOf("devnet").findIndex(([, symbol]) => symbol === "Crypto.SOL/USD");
const BOUNDS = [60n * E8, 120n * E8, 240n * E8];
const ranges = (w: Parameters<typeof base>[0], over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  ...base(w),
  format: Format.Ranges,
  answerCount: 4,
  subjects: [price(SOL)],
  values: BOUNDS,
  ...over,
});

describe("F5's opening in the SDK", () => {
  test("a ranges question on a price: accepted, then each refusal of the pair as the program's", async () => {
    const opened = await potWorld({ formats: 0b1111 });
    expect(await both(opened, ranges(opened))).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(opened, ranges(opened))).toEqual({ sdk: "DuplicateQuestion", program: "DuplicateQuestion" });
    const w = await potWorld({ formats: 0b1111 });
    const high = 100n * 10n * E8;
    const cases: [Partial<R.PotAsk>, R.BrotErrorName][] = [
      [{ values: [120n * E8, 60n * E8, 240n * E8] }, "CakeContentInvalid"],
      [{ values: [60n * E8, 60n * E8, 240n * E8] }, "CakeContentInvalid"],
      [{ values: [0n, 120n * E8, 240n * E8] }, "CakeContentInvalid"],
      [{ values: [60n * E8], answerCount: 2 }, "CakeContentInvalid"],
      [{ values: [60n * E8], answerCount: 1 }, "CakeContentInvalid"],
      [{ values: Array.from({ length: 8 }, (_, i) => (BigInt(i) + 60n) * E8), answerCount: 9 }, "CakeContentInvalid"],
      [{ values: [...BOUNDS, 5n] }, "CakeContentInvalid"],
      [{ orderDesc: true }, "CakeContentInvalid"],
      [{ epochStart: 5n, epochEnd: 6n }, "CakeContentInvalid"],
      [{ subjects: [price(SOL), price(0)] }, "CakeContentInvalid"],
      [{ values: [1n * E8, 120n * E8, 240n * E8] }, "AnswerImpossibleAtBirth"],
      [{ values: [60n * E8, 120n * E8, high * 5n] }, "AnswerImpossibleAtBirth"],
      [{ deadlineAt: ranges(w).deadlineAt + 1n }, "CakeContentInvalid"],
    ];
    for (const [over, error] of cases)
      expect([over, await both(w, ranges(w, over))]).toEqual([over, { sdk: error, program: error }]);
    // The live account: another feed's, none; and a price too old to read.
    expect(await both(w, ranges(w), "paid", { liveAt: P.BTC_USD_ACCOUNT })).toEqual({
      sdk: "MetricAccountMismatch",
      program: "MetricAccountMismatch",
    });
    const t = now(w.client);
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: t - 100_000n, postedSlot: 1n });
    // In SOL the opening's own charge reads the same account first (`SolUsdStale`); in USDC only the level's read is left.
    const stale = await both(w, ranges(w));
    expect([stale.sdk, stale.program]).toEqual(["SolUsdStale", "SolUsdStale"]);
    const usdc = await both(w, ranges(w), "paid", { currency: 1 });
    expect([usdc.sdk, usdc.program]).toEqual(["PriceStale", "PriceStale"]);
  });

  test("a ranges question on the Clock: E the next epoch, the deadline in E + 1's window, bounds no pace can make impossible", async () => {
    const w = await potWorld({ formats: 0b1111, sources: 1 << 4 });
    setMainnetEpochSchedule(w.client);
    const t = now(w.client);
    const s0 = t - 40_000n;
    clockAt(w, { slot: firstSlot(E0) + 100_000n, epoch: E0, unix: t, start: s0 });
    const slotsSecs = 172_800n;
    const clock = (over: Partial<R.PotAsk> = {}): R.PotAsk => ({
      format: Format.Ranges,
      answerCount: 4,
      subjects: [{ source: SubjectSource.Clock }],
      deadlineAt: onGrid(s0 + 3n * slotsSecs),
      epochStart: E0 + 1n,
      epochEnd: E0 + 2n,
      values: [400n, 500n, 600n],
      ...over,
    });
    const cases: [Partial<R.PotAsk>, R.BrotErrorName][] = [
      [{ epochStart: E0 + 2n, epochEnd: E0 + 3n }, "WindowOutOfRange"],
      [{ epochStart: E0, epochEnd: E0 + 1n }, "WindowOutOfRange"],
      [{ epochEnd: E0 + 3n }, "CakeContentInvalid"],
      [{ epochStart: 0n, epochEnd: 0n }, "CakeContentInvalid"],
      [{ deadlineAt: onGrid(s0 + 4n * slotsSecs) }, "WindowOutOfRange"],
      [{ deadlineAt: onGrid(s0 + 1n * slotsSecs - 3_600n) }, "WindowOutOfRange"],
      [{ values: [200n, 500n, 600n] }, "AnswerImpossibleAtBirth"],
      [{ values: [400n, 500n, 1_001n] }, "AnswerImpossibleAtBirth"],
      [{ values: [400n, 400n, 600n] }, "CakeContentInvalid"],
    ];
    for (const [over, error] of cases)
      expect([over, await both(w, clock(over))]).toEqual([over, { sdk: error, program: error }]);
    // The edges that pass: 201 and 1,000 ms, the deadline at E + 2's start at the measured pace.
    for (const values of [
      [201n, 500n, 1_000n],
      [400n, 500n, 600n],
    ])
      expect(await both(await sameWorld(), clock({ values }))).toEqual({ sdk: "accepted", program: "accepted" });
    async function sameWorld() {
      const fresh = await potWorld({ formats: 0b1111, sources: 1 << 4 });
      setMainnetEpochSchedule(fresh.client);
      clockAt(fresh, {
        slot: firstSlot(E0) + 100_000n,
        epoch: E0,
        unix: now(fresh.client),
        start: now(fresh.client) - 40_000n,
      });
      return fresh;
    }
  });
});
