/**
 * Purpose: a race in step is served before one catching up (Sprint 54, lane qs; carried since Sprint 52, red team M6: "starvation of a later-closing
 *          race is alerted, not prevented"): the races' pass spends a time budget and a request cap, and a race 30 days behind (43,200 minutes) can
 *          spend all of it, so the race that needs one request a minute never got its turn when the catching-up one closes its book first. `catchingUp`
 *          says a race is behind when its unread minutes pass one run's scan (30); the pass then serves the races in step first, each group by the
 *          nearest book close. Counted: with the budget a catching-up race spends whole, the race in step still reads its minute every run, and the
 *          race catching up gets the rest; without the order the same run reads nothing of the race in step.
 *          Fix round (the red team's L7): "in step first" must not spend the whole minute at the request cap with enough races in step (60 at the default
 *          cap, 5 at the least): while a race is catching up the races in step may use at most half of the minute's requests, so it gets the rest.
 * Version: 0.2.0
 * Sprint:  54 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { potCakeAddress } from "@brot/sdk/read";

import { RaceCap } from "../src/race-cap";
import { catchingUp, racePass } from "../src/race-pass";
import { scanOf } from "../src/race-state";
import { KEY } from "./kit/accounts";
import { DEADLINE, hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const NOW = DEADLINE - 30n * M; // thirty minutes before the deadline, the book an hour after it
type T = Awaited<ReturnType<typeof taskOf>>;
const old = (close: bigint) => {
  const cake = race({ bookClosesAt: close });
  (cake.content as { opensAt: bigint }).opensAt = OPEN - 30n * 86_400n;
  (cake as { createdAt: bigint }).createdAt = OPEN - 30n * 86_400n;
  return cake;
};

/** A keeper with two races on one memory and one clock; each request to the service takes 130 ms of it. */
async function two() {
  let nowMs = 1_000_000;
  const { client, asked } = hermesOf(() => 1n);
  const slow = {
    async updateAt(feeds: readonly string[], minute: bigint) {
      nowMs += 130;
      return client.updateAt(feeds, minute);
    },
  };
  const now = NOW;
  // The race catching up closes its book FIRST (the old order, nearest close first, served it first); the race in step closes two hours later.
  const behind = await taskOf(old(DEADLINE + 3_600n), now, slow as never);
  const step = await taskOf(race({ bookClosesAt: DEADLINE + 7_200n }), now, slow as never);
  (step.task as { cakeAt: unknown }).cakeAt = await potCakeAddress(KEY(22));
  (step.task as { deps: unknown }).deps = behind.task.deps; // one keeper: one memory, one clock
  (behind.task.deps as { nowMs: () => number }).nowMs = () => nowMs;
  scanOf(behind.task.deps.memory.race, step.task.cakeAt).frontier = now - 3n * M; // in step: three minutes unread
  const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
  return { behind, step, report, asked, deps: behind.task.deps, clock: () => nowMs };
}
const frontierOf = (t: { deps: T["task"]["deps"] }, at: string) => scanOf(t.deps.memory.race, at).frontier;

describe("the races' pass: in step before catching up", () => {
  test("catchingUp: unread minutes past one run's thirty; none yet counts from the opening", async () => {
    const { behind, step, deps } = await two();
    expect([catchingUp(behind.task, deps.memory.race), catchingUp(step.task, deps.memory.race)]).toEqual([true, false]);
    scanOf(deps.memory.race, step.task.cakeAt).frontier = NOW - 40n * M; // forty minutes behind: catching up too
    expect(catchingUp(step.task, deps.memory.race)).toBe(true);
    scanOf(deps.memory.race, step.task.cakeAt).frontier = NOW - 30n * M; // the thirty minutes of one run: in step
    expect(catchingUp(step.task, deps.memory.race)).toBe(false);
  });

  test("a run whose budget the catching-up race would spend whole still serves the race in step, which closes its book later", async () => {
    const r = await two();
    r.deps.budgetMs = 5_000; // 38 requests of the fake service at 130 ms: less than the 120 minutes the catching-up race would read
    const before = frontierOf(r, r.step.task.cakeAt)!;
    await racePass(r.deps, [r.behind.task, r.step.task], null, r.report);
    expect(frontierOf(r, r.step.task.cakeAt)! > before).toBe(true); // the race in step read its minutes first
    expect(frontierOf(r, r.behind.task.cakeAt)).not.toBeNull(); // and the catching-up one got what was left
    // the order the request log shows: the minutes asked first are the race in step's (the last three minutes before `now`)
    expect(r.asked[0]).toBe(NOW - 2n * M); // the first minute asked is the race in step's first unread one (its frontier was NOW - 3 minutes)
  });

  test("two races in step are both served, whatever order they come in: they are cheap", async () => {
    const r = await two();
    scanOf(r.deps.memory.race, r.behind.task.cakeAt).frontier = NOW - 5n * M; // both in step now
    expect([catchingUp(r.behind.task, r.deps.memory.race), catchingUp(r.step.task, r.deps.memory.race)]).toEqual([false, false]);
    r.deps.budgetMs = 5_000;
    await racePass(r.deps, [r.step.task, r.behind.task], null, r.report);
    expect(frontierOf(r, r.behind.task.cakeAt)).toBe(NOW - 1n * M); // up to the last minute whose proof can exist (five seconds settle)
    expect(frontierOf(r, r.step.task.cakeAt)).toBe(NOW - 1n * M);
  });
});

describe("the red team's L7: in step first cannot starve the race catching up", () => {
  const capped = async (perMin: number, stepUnread: bigint, behindToo = true) => {
    const r = await two();
    r.deps.memory.raceCap = new RaceCap(perMin);
    r.deps.budgetMs = 60_000; // the cap, not the time, is what runs out
    scanOf(r.deps.memory.race, r.step.task.cakeAt).frontier = NOW - stepUnread * M; // in step (30 unread minutes or fewer) but with many minutes to read
    if (!behindToo) scanOf(r.deps.memory.race, r.behind.task.cakeAt).frontier = NOW - 5n * M;
    await racePass(r.deps, [r.step.task, r.behind.task], null, r.report);
    const inStep = r.asked.filter((m) => m > NOW - (stepUnread + 2n) * M).length;
    return { r, inStep, others: r.asked.length - inStep };
  };
  for (const perMin of [60, 10, 5])
    test(`a cap of ${perMin} a minute: the race in step takes at most half (${Math.ceil(perMin / 2)}), the one catching up the rest`, async () => {
      const { r, inStep, others } = await capped(perMin, 28n);
      const wanted = 27; // the race in step has 27 whole minutes to read: at the default cap of 60 it needs less than half, so the limit is not reached
      expect(inStep).toBe(Math.min(Math.ceil(perMin / 2), wanted));
      expect(others).toBe(perMin - inStep);
      expect(r.deps.memory.raceCap.used(r.clock())).toBe(perMin);
      expect(r.deps.memory.raceCap.stepLimit).toBeNull(); // the pass leaves no limit behind
    });
  test("with no race catching up the races in step keep the whole minute (the limit applies only while one is behind)", async () => {
    const { r, inStep, others } = await capped(10, 28n, false);
    expect([inStep, others]).toEqual([10, 0]);
    expect(r.deps.memory.raceCap.stepLimit).toBeNull();
  });
});
