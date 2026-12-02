/**
 * Purpose: two more days that send, counted in calls and asserted (Sprint 53's fix round, decision D27; differential M1 and M2): (e) 51 KNOWN pots
 *          that all reach their deadline on the same day: the pots' batch is 100 addresses a call (a pot and its Cake: 50 pots a call), so the 51st pot
 *          doubles the read, and every one of them is recorded, resolved, finalized and closed that day (no confirmed pot waits); (f) a pusher that
 *          wakes the keeper every 15 s (the cycle then runs at the old cadence whatever the pace says: the cadence KEEPER_PACE=off has) with one hostile
 *          pot spending its bound, against a budget whose idle reserve is the pace-off day's. Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { lamports } from "@solana/kit";
import { Status } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { ask, E8, openPot, PotFormat, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, now, setTime } from "../../../tests/brot/setup";
import { DEFAULT_DAILY_CALLS, IDLE_CALLS_PACE_OFF } from "../src/call-budget";
import { arm, cleanDayAfter, confirmedWaiting, contextOf, DAY, hostilePots, inLanes, say, stateOf, walk, world } from "./kit/day-kit";

const LIMIT = DEFAULT_DAILY_CALLS;

describe("more days that send, counted in calls against the day's budget", () => {
  test("(e) 51 known pots, all at their deadline the same day: recorded, resolved, finalized and closed, under the budget", async () => {
    const { w, k } = await world();
    const ats = [];
    w.client.svm.airdrop(w.creator.address, lamports(1_000n * P.SOL)); // 51 paid openings, 4.2 SOL each
    for (let i = 0n; i < 51n; i++) {
      // one distinct question each: the grid's floor moves a dollar a pot; nobody enters (a pot nobody entered finalizes at once after its review)
      const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [(100n + i) * E8, (200n + i) * E8, E8] });
      const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
      expectOk(at.sent);
      ats.push(at);
    }
    const deadline = readPot(w, ats[0]!.pot).deadline_at as bigint;
    expect(ats.every((at) => readPot(w, at.pot).deadline_at === deadline)).toBe(true);
    setTime(w.client, deadline - 6n);
    const start = deadline - 6n;
    arm(k, LIMIT);
    const day = await walk(w, k, contextOf(k), start, { seconds: 86_390 });
    say("(e) 51 known pots at their deadline", day);
    expect(day.total).toBe(4_296); // counted at ee47c0f8 (Sprint 54, the keeper's day, step 0)
    expect(day.lanes).toEqual(inLanes({ F: 2_766, W: 306, D: 510, Q: 714 })); // the 51 Cakes' resolutions are W (until stage 2's table), their records D, the pots' work Q (fix round: a finalization's simulation is Q, only its send D: 51 calls moved D to Q)
    expect(day.total).toBeLessThan(LIMIT);
    expect(ats.filter((at) => !gone(w, at.pot)).map((at) => stateOf(w, at.pot).status)).toEqual([]); // every pot closed: none waits
    expect(day.by.getMultipleAccounts).toBeGreaterThan(2_200); // the pots' batch is two calls from the 51st pot
    expect(now(w.client)).toBeLessThan(start + DAY);
  }, 1_800_000);

  test("(f) a pusher that wakes the keeper every 15 s, one hostile pot spending its bound: under the budget of the pace-off day", async () => {
    const { w, k, unreadable } = await world();
    const [at] = await hostilePots(w, k, unreadable, 1, 150);
    const start = cleanDayAfter(w, [at!]);
    arm(k, LIMIT, IDLE_CALLS_PACE_OFF);
    const day = await walk(w, k, contextOf(k), start, { seconds: 86_390, idleMs: 15_000 });
    say("(f) one hostile pot spending its bound, the cycle every 15 s", day);
    expect(day.cycles).toBeGreaterThan(5_700); // 5,760 at 15 s: the head batch alone is that many calls
    expect(day.total).toBe(7_851); // counted at ee47c0f8 (step 0)
    expect(day.lanes).toEqual(inLanes({ F: 6_542, Q: 1_309 }));
    expect(day.sends).toBeGreaterThanOrEqual(200);
    expect(day.total).toBeLessThan(LIMIT);
    expect(stateOf(w, at!.pot).status).toBe(Status.InReview);
    expect(confirmedWaiting(w, [at!])).toEqual([]); // no confirmed pot waits
  }, 1_800_000);
});
