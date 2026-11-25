/**
 * Purpose: a pot join's `min_return_bps` as a true floor (QUESTION-FORMATS-SPEC 1.0.5 sections 7.1 and 7.2; red team M2 and
 *          coordinator M1, ORCH 2026-11-25), against the binary: the SDK's `potEstimateBps`, weighted by the join's own time
 *          (`checkPotJoin`), at the knee of the weight curve, three quarters through the entry period and the second before
 *          the close. At each time the floor falls with the curve, the program accepts a join signed for exactly the SDK's
 *          figure and refuses one bps above it (`ReturnBelowMinimum`), and the first half of the period is the best case.
 *          Needs the SBF build. Filter: `bun test tests/ -t "a pot join's floor"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import * as P from "../brot/program";
import { later } from "../brot/questions-cake-flow";
import { readPot } from "../brot/questions-pot-kit";
import { fundedWallet, setTime } from "../brot/setup";
import { both, floorOf, opened } from "./pot-join-both";

describe("a pot join's floor", () => {
  test("weighted by the join's own time: the SDK's figure is the program's boundary at the knee, late and at the close", async () => {
    const { w, o } = await opened();
    const pot = readPot(w, o.pot);
    const [opens, close] = [pot.opens_at as bigint, pot.entries_close_at as bigint];
    const period = close - opens;
    // Money on both answers first, so the join is a split: 1 SOL on answer 0, 3 SOL on answer 1.
    const [first, second] = [await fundedWallet(w), await fundedWallet(w)];
    expect(await both(w, o, first, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, o, second, 1, 3n * P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    const times = [opens + period / 2n, opens + (period * 143n) / 168n, close - 1n];
    const at = (t: bigint) => {
      setTime(w.client, t);
      later(w, 0n);
    };
    const probe = await fundedWallet(w);
    const floors: bigint[] = [];
    for (const t of times) {
      at(t);
      floors.push((await floorOf(w, o, probe, 0, P.SOL))!);
    }
    // The weight is the amount up to the knee and falls after it: the floor falls with it, strictly.
    expect(floors[0]! > floors[1]! && floors[1]! > floors[2]!).toBe(true);
    for (const t of times) {
      at(t);
      const baker = await fundedWallet(w);
      const floor = (await floorOf(w, o, baker, 0, P.SOL))!;
      const refused = { sdk: "ReturnBelowMinimum", program: "ReturnBelowMinimum" };
      expect(await both(w, o, baker, 0, P.SOL, { minReturnBps: Number(floor) + 1 })).toEqual(refused);
      expect(await both(w, o, baker, 0, P.SOL, { minReturnBps: Number(floor) })).toEqual({
        sdk: "accepted",
        program: "accepted",
      });
    }
  });

  test("in the first half of the period the weight is the amount: the figure is the best case, and a first baker alone pays no fee", async () => {
    const { w, o } = await opened();
    const pot = readPot(w, o.pot);
    const opens = pot.opens_at as bigint;
    const alone = await fundedWallet(w);
    // Alone on a pot: `amount − one-sided fee`, the first baker pays none: 10,000 bps whatever the time of the first half.
    for (const t of [opens + 1n, opens + (pot.entries_close_at - opens) / 2n]) {
      setTime(w.client, t);
      later(w, 0n);
      expect(await floorOf(w, o, alone, 0, P.SOL)).toBe(10_000n);
    }
    // Past the knee a lone join's figure is still the one-sided one: no weight reaches it.
    setTime(w.client, (pot.entries_close_at as bigint) - 1n);
    later(w, 0n);
    expect(await floorOf(w, o, alone, 0, P.SOL)).toBe(10_000n);
    expect(
      R.potEstimateBps({
        ...{ amount: P.SOL, weighted: P.SOL / 2n, answerAfter: 2n * P.SOL, others: P.SOL },
        ...{ prizes: 0n, feeBps: 1000, feeCapBps: 300, oneSidedFeeBps: 100, creatorShareBps: 100, isFirst: false },
      }) < 10_000n,
    ).toBe(true);
  });
});
