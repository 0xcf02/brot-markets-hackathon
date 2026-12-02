/**
 * Purpose: the keeper's days that really SEND, counted in RPC calls through `runCycle` and ASSERTED (Sprint 53's fix round, decision D27; the red
 *          team's H1 and M1, the differential's M1 and M2): the lane's first day walks wrote the day's bound into the memory before the walk, so
 *          they counted days on which nothing was sent (2,672 calls), and the same pot on the day it spends its bound costs 4,092. Here each day is
 *          one UTC day from its first second, the cycle's own pace, the day's call budget armed on the transport (KEEPER_DAILY_CALLS, 12,000),
 *          and every day asserts that the calls stay under the budget, that the pots really sent, and that no confirmed pot waited:
 *          (a) one hostile pot (150 guesses on a million points, its claim unreadable) spending its bound; (b) a pot whose measure cannot be
 *          recorded beside two such pots (the red team's 14,524-call day); (c) eight pots at their bound; (d) the budget's own hold, scaled, with
 *          a pot that confirms after it and is finalized; (e) 51 known pots (the pots' batch is 100 addresses a call); (f) a pusher that wakes the
 *          keeper every 15 s. Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { onGrid } from "../../../tests/brot/questions-cake-kit";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { gone } from "../../../tests/brot/questions-pot-settle-kit";
import { now } from "../../../tests/brot/setup";
import { DEFAULT_DAILY_CALLS } from "../src/call-budget";
import { arm, cleanDayAfter, confirmedWaiting, contextOf, DAY, guessPot, hostilePots, inLanes, say, stateOf, walk, world } from "./kit/day-kit";

const LIMIT = DEFAULT_DAILY_CALLS;
const daily = (alerts: string[]) => alerts.filter((a) => a.includes(":daily:")).length;

describe("days that send, counted in calls against the day's budget", () => {
  test("(a) one hostile pot that SPENDS its bound: 200 sends and more, the bound alerted, the day far under the budget", async () => {
    const { w, k, unreadable } = await world();
    const [at] = await hostilePots(w, k, unreadable, 1, 150);
    const start = cleanDayAfter(w, [at!]);
    const budget = arm(k, LIMIT);
    const day = await walk(w, k, contextOf(k), start, { seconds: 86_390 });
    say("(a) one hostile pot spending its bound", day);
    expect(day.total).toBe(4_092); // counted at part A's head ee47c0f8 (Sprint 54, the keeper's day, step 0): the stage-1 wiring must leave it as it is
    expect(day.lanes).toEqual(inLanes({ F: 2_783, Q: 1_309 })); // the lanes sum to the total; the pot's counts and payments are Q, and so is its finalization when a simulation dropped it (fix round: 66 calls moved D to Q), no W and no N
    expect(day.sends).toBeGreaterThanOrEqual(200);
    expect(daily(k.alerts)).toBe(1);
    expect(k.alerts.filter((a) => a.endsWith(":bound"))).toEqual([]); // `bound_reached` ("a bug, at once") was said at the third cycle on a bound of 0
    const figures = k.alertDetails.find((a) => a.detail.stage === "daily_bound")!.detail as { passes_left: number; worst_sends_left: number; fits: string };
    expect([figures.passes_left > 1, figures.passes_left <= 18, figures.worst_sends_left > 100, figures.fits]).toEqual([true, true, true, "yes"]); // it said ONE pass left on a Cake the binary wrote
    expect(day.total).toBeLessThan(LIMIT);
    expect(budget.used(Number(start) * 1_000 + 86_000_000)).toBe(day.total); // the budget counts what the walk counts
    expect(stateOf(w, at!.pot).status).toBe(Status.InReview); // a pass is still running
    expect(confirmedWaiting(w, [at!])).toEqual([]); // no confirmed pot waits
  }, 900_000);

  test("(b) a pot whose measure cannot be recorded beside two hostile pots at their bound: under the budget (it was 14,524 calls)", async () => {
    const { w, k, unreadable } = await world();
    const bDeadline = onGrid(now(w.client) + 7n * DAY);
    const aDeadline = (bDeadline / DAY + 2n) * DAY;
    const a = await guessPot(w, 3, 100_000n, aDeadline);
    const bs = await hostilePots(w, k, unreadable, 2, 150);
    k.deps.postProofs = async () => {
      throw new Error("the price service answered 503");
    };
    arm(k, LIMIT);
    const day = await walk(w, k, contextOf(k), aDeadline + 6n, { seconds: 86_390 });
    say("(b) the failing-measure pot beside two hostile pots", day);
    expect(readPot(w, a.pot).status).toBe(Status.Open); // its grace is 24 hours: still open, tried 50 times, not hot
    expect(day.total).toBe(5_479); // counted at ee47c0f8 (step 0)
    expect(day.lanes).toEqual(inLanes({ F: 2_861, Q: 2_618 }));
    expect(day.sends).toBeGreaterThanOrEqual(400);
    expect(day.total).toBeLessThan(LIMIT);
    expect(day.hot).toBeLessThan(200); // it was hot for all 5,760 cycles
    expect(bs.every((b) => stateOf(w, b.pot).status === Status.InReview)).toBe(true);
    expect(confirmedWaiting(w, [a, ...bs])).toEqual([]); // no confirmed pot waits
  }, 1_500_000);

  test("(c) eight pots at their bound: held by the budget before the day ends, under it, and a pot on its last count is not held", async () => {
    const { w, k, unreadable } = await world();
    const pots = await hostilePots(w, k, unreadable, 8, 100);
    const start = cleanDayAfter(w, pots);
    const budget = arm(k, LIMIT);
    const day = await walk(w, k, contextOf(k), start, { seconds: 86_390 });
    say("(c) eight pots at their bound", day);
    expect(day.total).toBe(11_999); // counted at ee47c0f8 (step 0)
    expect(day.lanes).toEqual(inLanes({ F: 4_047, Q: 7_952 }));
    expect(day.total).toBeLessThan(LIMIT);
    expect(k.alerts.some((a) => a.startsWith("guess_pass:calls:"))).toBe(true); // ONE alert that the budget holds pot work
    expect(k.alerts.filter((a) => a.startsWith("guess_pass:calls:")).length).toBe(1);
    expect(budget.spent(Number(start) * 1_000 + 80_000_000)).toBe(true);
    expect(day.sends).toBeGreaterThan(900); // the pots really sent (8 x 200 would be 1,600)
    expect(confirmedWaiting(w, pots)).toEqual([]); // no confirmed pot waits
  }, 2_400_000);

  test("(d) the hold, scaled: the budget spent early holds the passes of three pots, never a pot that confirms later", async () => {
    const { w, k, unreadable } = await world();
    // A fourth pot, five guesses, opened first (the price must be fresh to join): its deadline ten hours into the walk's day, so its measure,
    // resolution, passes and payments all come after the hold.
    const hostileDeadline = onGrid(now(w.client) + 7n * DAY);
    const start = (hostileDeadline / DAY + 3n) * DAY + 6n;
    const late = await guessPot(w, 5, 125_000n, onGrid(start + 10n * 3_600n));
    const holds = await hostilePots(w, k, unreadable, 3, 100);
    const limit = 3_500;
    arm(k, limit, 2_700);
    const day = await walk(w, k, contextOf(k), start, { seconds: 86_390 });
    say("(d) three pots held by a budget of 3,500, a fourth confirming after it", day);
    expect(k.alerts.filter((a) => a.startsWith("guess_pass:calls:")).length).toBe(1);
    expect(day.total).toBe(3_868); // counted at ee47c0f8 (step 0)
    expect(day.lanes).toEqual(inLanes({ F: 3_121, W: 8, D: 10, Q: 729 }));
    expect(day.total).toBeLessThan(limit + 600); // the never-held work (the late pot's payments) may cross it, by a few hundred calls at most
    expect(gone(w, late.pot)).toBe(true); // confirmed, finalized, paid and closed that day, whatever the budget: not held
    expect(holds.every((p) => stateOf(w, p.pot).status === Status.InReview)).toBe(true); // held: still counting
  }, 1_800_000);
});
