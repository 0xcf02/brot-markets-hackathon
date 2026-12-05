/**
 * Purpose: a pot join's landing margin (Sprint 49's audit, I2; QUESTION-FORMATS-SPEC 1.0.5 sections 7.1 and 7.2), against
 *          the binary: a preparation signs the floor of the join as it may land a minute later (`weighAt`), so a slow
 *          signature in the falling half of the entry period is still accepted; near the close, where a minute later is
 *          past the entries, the floor is the one of the period's last second, which the program accepts and the floor of
 *          `now` it refuses. `weighAt` never raises a figure and never moves a time earlier than `now`.
 *          Needs the SBF build. Filter: `bun test tests/ -t "a pot join's landing margin"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { CAKE_LANDING_MARGIN_SECS } from "@brot/sdk/tx";

import * as P from "../brot/program";
import { later } from "../brot/questions-cake-flow";
import { readPot } from "../brot/questions-pot-kit";
import { fundedWallet, setTime } from "../brot/setup";
import { both, inputOf, opened } from "./pot-join-both";

describe("a pot join's landing margin", () => {
  test("the floor signed for a minute later is accepted when the signature is slow; near the close, the last second's", async () => {
    const { w, o } = await opened();
    const pot = readPot(w, o.pot);
    const [opens, close] = [pot.opens_at as bigint, pot.entries_close_at as bigint];
    const [first, second] = [await fundedWallet(w), await fundedWallet(w)];
    expect(await both(w, o, first, 0, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, o, second, 1, 3n * P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    const at = (t: bigint) => {
      setTime(w.client, t);
      later(w, 0n);
    };
    const floors = async (baker: Awaited<ReturnType<typeof fundedWallet>>, margin: bigint) => {
      const input = await inputOf(w, o, baker, 0, P.SOL, {});
      const now = input.now;
      const [today, ahead] = [R.checkPotJoin(input), R.checkPotJoin({ ...input, weighAt: now + margin })];
      if (!today.ok || !ahead.ok) throw new Error("the join is refused");
      return { today: today.estimateBps, ahead: ahead.estimateBps };
    };
    // In the falling half, a minute later weighs less: the figure signed for it is lower, and a slow signature lands.
    const t = close - 3_600n;
    at(t);
    const slow = await fundedWallet(w);
    const mid = await floors(slow, CAKE_LANDING_MARGIN_SECS);
    expect(mid.ahead < mid.today).toBe(true);
    at(t + CAKE_LANDING_MARGIN_SECS);
    expect(await both(w, o, slow, 0, P.SOL, { minReturnBps: Number(mid.ahead) })).toEqual({
      sdk: "accepted",
      program: "accepted",
    });
    // Signed for `now`'s figure and landed a minute on, the same join is what the program refuses.
    at(t);
    const stale = await fundedWallet(w);
    const unsafe = (await floors(stale, 0n)).today;
    at(t + CAKE_LANDING_MARGIN_SECS);
    expect((await both(w, o, stale, 0, P.SOL, { minReturnBps: Number(unsafe) })).program).toBe("ReturnBelowMinimum");
    // Thirty seconds from the close, a minute later is past the entries: the floor is the last second's.
    at(close - 30n);
    const near = await fundedWallet(w);
    const edge = await floors(near, CAKE_LANDING_MARGIN_SECS);
    at(close - 1n);
    const last = (await floors(near, 0n)).today;
    expect(edge.ahead).toBe(last);
    expect(edge.ahead < edge.today).toBe(true);
    expect(await both(w, o, near, 0, P.SOL, { minReturnBps: Number(edge.ahead) })).toEqual({
      sdk: "accepted",
      program: "accepted",
    });
    // The first half of the period: the weight is the amount, so nothing changes. And a time before `now` moves nothing.
    at(opens + 10n);
    const early = await fundedWallet(w);
    const input = await inputOf(w, o, early, 0, P.SOL, {});
    const plain = R.checkPotJoin(input);
    expect(plain.ok && plain.estimateBps).toBe(
      (R.checkPotJoin({ ...input, weighAt: input.now - 100n }) as never as { estimateBps: bigint }).estimateBps,
    );
    expect(R.checkPotJoin({ ...input, weighAt: input.now + 60n })).toEqual(plain);
  });
});
