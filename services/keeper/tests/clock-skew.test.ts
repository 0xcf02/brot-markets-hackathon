/**
 * Purpose: the standing skew check (src/clock-skew.ts; Sprint 51 fix round, lane qs; a proposal, not wired): a cluster ahead of Pyth,
 *          level, or at most 20 s behind is acceptable; one more than 20 s behind is refused with the figure; the posting delay is
 *          not skew.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";

import { SKEW_MARGIN_SECS, skewCheck } from "../src/clock-skew";

describe("the standing skew check", () => {
  test("ahead, level and a few seconds behind pass; more than the margin behind is refused", () => {
    expect(skewCheck(1_000n, 995n)).toEqual({ ok: true, behindSecs: 0n }); // the cluster ahead of Pyth
    expect(skewCheck(1_000n, 1_000n)).toEqual({ ok: true, behindSecs: 0n });
    expect(skewCheck(1_000n, 1_000n + SKEW_MARGIN_SECS)).toEqual({ ok: true, behindSecs: SKEW_MARGIN_SECS });
    const behind = skewCheck(1_000n, 1_000n + SKEW_MARGIN_SECS + 1n);
    expect(behind).toMatchObject({ ok: false, behindSecs: SKEW_MARGIN_SECS + 1n });
  });

  test("the posting delay is not skew", () => {
    expect(skewCheck(1_000n, 1_030n, 15n)).toEqual({ ok: true, behindSecs: 15n });
    expect(skewCheck(1_000n, 1_040n, 15n)).toMatchObject({ ok: false, behindSecs: 25n });
  });
});
