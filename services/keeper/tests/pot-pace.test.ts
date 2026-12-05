/**
 * Purpose: a pot is hot only while a step of it is due or near (src/pot-pace.ts, src/pace.ts, src/cycle.ts; Sprint 52's fix round, red team H2,
 *          decision 2). Before: any pot the keeper knew kept the cycle at 15 s for its whole life, so ONE guess pot waiting 7 days for its
 *          deadline cost 5,760 cycles a day, each with the head batch and the pots' batch: 11,520 reads of the free plan's 13,600. After: an
 *          Open pot of a question that reads Pyth prices alone is quiet until two minutes before its record is due (the idle cadence,
 *          40 s, and the pots' batch read every ten minutes: 2,304 reads a day, counted here by walking a day of the real rules); a race, F9,
 *          a pool, a curve or a counter was hot as before until Sprint 53 (now polled, s53-keeper.test.ts); an in-review pot is quiet until its question is final, and a final or settling
 *          pot holds the cadence only while the last run of the pots sent something.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, SubjectSource } from "@brot/sdk/read";

import { paceOf, waitMs } from "../src/pace";
import { NEAR_SECS, potsReadDue, potTurn, QUIET_REREAD_MS, type PotsCache } from "../src/pot-pace";
import type { PotAt } from "../src/pot-chain";

const BASE = 1_800_000_000n;
const DEADLINE = BASE + 7n * 86_400n;
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 9n, epoch: 1n }) as never;

function cakeOf(o: { format?: Format; source?: SubjectSource; state?: CakeState; recorded?: number } = {}) {
  return {
    state: o.state ?? CakeState.Open,
    format: o.format ?? Format.Guess,
    subjectCount: 1,
    subjects: [{ source: o.source ?? SubjectSource.PythPrice, field: 0, group: 0, direction: 0, account: "11111111111111111111111111111111", feedId: new Uint8Array(32) }],
    recorded: o.recorded ?? 0,
    records: [{ baseline: 0n, measure: 0n, eventAt: 0n, baselineSlot: 0n, measureSlot: 0n, exponent: -8 }],
    content: { opensAt: BASE - 100n, deadlineAt: DEADLINE, epochStart: 0n, epochEnd: 0n, targets: [10_000n, 20_000n, 100n], bounds: [], threshold: 0n },
    infoAt: 0n,
    bookClosesAt: o.format === Format.Race ? DEADLINE + 3_600n : 0n, // a race's book closes an hour after the deadline
    priceGraceSecs: 86_400,
    counterGraceSecs: 300,
    reserved: new Uint8Array(107),
  };
}
const potOf = (status: Status, cake: unknown, over: Record<string, unknown> = {}): PotAt =>
  ({
    address: "P",
    cakeAt: "C",
    cake,
    pot: {
      ...{ status, voidReason: 0, finalAt: 0n, entriesCloseAt: BASE, reviewEndsAt: 0n, contestState: 0, contestStageEndsAt: 0n },
      ...{ contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, entryCount: 0, joinCount: 0, joinsTallied: 0, ...over },
    },
  }) as unknown as PotAt;
const QUIET = {
  counts: { resolved: 0, wouldResolve: 0, notYet: 0, refused: 0, failed: 0 },
  settle: { enabled: true, pending: { tally: 0, finalize: 0 }, landed: 0, wouldSend: 0, refused: 0, failed: 0 },
  contest: null,
  pool: { landed: 0, failed: 0 },
};
const view = (pots: PotAt[], t: bigint) => ({ chain: chainAt(t), campaigns: [], pots }) as never;
const acted = (n: number): Record<string, unknown> => ({ cake: { pots: { pots: n, landed: n, refused: 0, failed: 0, wouldSend: 0 } } });

describe("a pot's turn on the clock", () => {
  const guess = (cake: unknown = cakeOf()) => potOf(Status.Open, cake);

  test("an open guess pot waiting for its deadline is quiet, its turn two minutes before the record is due", () => {
    const turn = potTurn(guess(), chainAt(BASE));
    expect(turn).toEqual({ hot: false, work: false, turn: DEADLINE - NEAR_SECS });
    expect(potTurn(guess(), chainAt(DEADLINE - NEAR_SECS - 1n)).hot).toBe(false);
    expect(potTurn(guess(), chainAt(DEADLINE - NEAR_SECS)).hot).toBe(true); // near
    expect(potTurn(guess(), chainAt(DEADLINE + 5n)).hot).toBe(true); // due
  });

  test("a pot whose duties follow no moment the plan can name is polled, hot only when decidable or due (Sprint 53, I2: it was hot for its life)", () => {
    for (const over of [{ format: Format.Race }, { format: Format.When, source: SubjectSource.Clock }, { source: SubjectSource.DbcGraduation }])
      expect(potTurn(guess(cakeOf(over)), chainAt(BASE))).toMatchObject({ hot: false, work: false, rereadMs: 60_000 }); // a race, F9, a curve
    expect(potTurn(guess(cakeOf({ source: SubjectSource.StakePoolYield })), chainAt(BASE)).hot).toBe(true); // a pool whose epoch has lapsed
    expect(potTurn(guess(null), chainAt(BASE)).hot).toBe(true); // a Cake that does not read
    expect(potTurn({} as PotAt, chainAt(BASE)).hot).toBe(true); // nothing can be told
    expect(potTurn(guess(cakeOf({ state: CakeState.Resolved })), chainAt(BASE)).hot).toBe(true);
  });

  test("an in-review pot is quiet until its question is final (its turn is the review's end); then it has work", () => {
    const review = potOf(Status.InReview, cakeOf({ state: CakeState.Resolved }), { reviewEndsAt: BASE + 43_200n });
    expect(potTurn(review, chainAt(BASE))).toEqual({ hot: false, work: false, turn: BASE + 43_200n });
    expect(potTurn(review, chainAt(BASE + 43_200n))).toMatchObject({ hot: false, work: true });
    expect(potTurn(potOf(Status.Settling, cakeOf({ state: CakeState.Resolved })), chainAt(BASE))).toMatchObject({ work: true });
  });
});

describe("what the pace does with the pots", () => {
  const quietPot = potOf(Status.Open, cakeOf());

  test("a quiet pot takes the idle cadence and wakes for its own turn", () => {
    const pace = paceOf(view([quietPot], BASE), QUIET as never);
    expect(pace.hot).toBeNull();
    expect(pace.dueInSecs).toBe(Number(DEADLINE - NEAR_SECS - BASE));
    expect(waitMs(pace, 15_000, 40_000)).toBe(40_000);
    const near = paceOf(view([quietPot], DEADLINE - 60n), QUIET as never);
    expect([near.hot, waitMs(near, 15_000, 40_000)]).toEqual(["pot", 15_000]);
    // the wake lands on the turn: a deadline 100 s out waits only until the turn, never past it
    expect(waitMs(paceOf(view([quietPot], DEADLINE - NEAR_SECS - 10n), QUIET as never), 15_000, 40_000)).toBe(15_000);
  });

  test("a pot with work holds the cadence only while the last run of the pots sent something", () => {
    const settling = potOf(Status.Settling, cakeOf({ state: CakeState.Resolved }));
    expect(paceOf(view([settling], BASE), { ...QUIET, ...acted(3) } as never).hot).toBe("pot");
    expect(paceOf(view([settling], BASE), { ...QUIET, ...acted(0) } as never).hot).toBeNull(); // waiting in its own back-off
    expect(paceOf(view([settling], BASE), QUIET as never).hot).toBe("pot"); // no run yet: nothing is known
  });
});

describe("the reads of a day, one guess pot waiting 7 days for its deadline", () => {
  const quietPot = () => potOf(Status.Open, cakeOf());
  /** A day of the real rules: a cycle, its pace, the pots' batch only when `potsReadDue` says. */
  function readsInADay() {
    let [nowMs, calls, potReads]: [number, number, number] = [0, 0, 0];
    let cache: PotsCache = null;
    const pots = [quietPot()];
    while (nowMs < 86_400_000) {
      const at = BASE + BigInt(Math.floor(nowMs / 1_000));
      calls++; // the head batch
      if (potsReadDue(cache, { nowMs, discoverAtMs: Infinity, chain: chainAt(at) })) {
        calls++;
        potReads++;
        cache = { pots, atMs: nowMs };
      }
      nowMs += waitMs(paceOf(view(pots, at), QUIET as never), 15_000, 40_000);
    }
    return { calls, potReads };
  }

  test("before: 5,760 cycles at 15 s, two reads each, 11,520 of the day's 13,600; after: about a fifth of that", () => {
    const before = (86_400 / 15) * 2;
    expect(before).toBe(11_520);
    const { calls, potReads } = readsInADay();
    expect(potReads).toBe(86_400_000 / QUIET_REREAD_MS); // the first read at 0, then one every ten minutes: 144
    expect(calls).toBe(86_400 / 40 + potReads); // the head batch every 40 s
    expect(calls).toBeLessThan(2_400);
    expect(calls).toBeLessThan(before / 4);
  });
});
