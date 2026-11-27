/**
 * Purpose: the fix round's race cap (Sprint 52, lane qs; red team M6, differential D-3 and D-4; decision 7), on the fake service: a
 *          catch-up asks four minutes at once and one burst of four 429s is ONE pause of 30 s (then 60 s for the next burst, never 240 s);
 *          every race the cap or a pause delays is MARKED (`deferred`) and alerted `rate_limited` after five minutes, not only the race
 *          that got the 429; a cap below what one minute of one race needs (5 requests) is refused at start with its reason; and the
 *          cold catch-up of a 30-day race is 43,200 requests, 12 hours at the default 60 a minute.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";

import { HermesRefused } from "../src/pyth-hermes";
import { capFromEnv, DEFAULT_RACE_REQUESTS_PER_MIN, MIN_RACE_REQUESTS_PER_MIN, PAUSE_FIRST_MS, RaceCap } from "../src/race-cap";
import { DEFERRED_ALERT_SECS } from "../src/race-alerts";
import { touchTasks } from "../src/race-duty";
import { scanOf } from "../src/race-state";
import { hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const flat = () => 1n;

/** A race 45 minutes behind (a catch-up: four minutes at once) with a clock the test moves. */
async function behind(cap: RaceCap, fail: () => Error | null) {
  const { client, asked } = hermesOf(flat, fail);
  const t = await taskOf(race(), OPEN + 45n * M, client);
  t.memory.raceCap = cap;
  const clock = { ms: 1_000_000 };
  t.task.deps.nowMs = () => clock.ms;
  const run = (secs: number) => {
    clock.ms = 1_000_000 + secs * 1_000;
    (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = OPEN + 45n * M + BigInt(secs);
    t.task.nowMs = clock.ms;
    return touchTasks(t.task, clock.ms + 60_000);
  };
  return { t, asked, run, at: (secs: number) => 1_000_000 + secs * 1_000 };
}

describe("the 429 pause counts a burst once", () => {
  test("a catch-up of four minutes at once, all four answered 429, is one pause of 30 s, and the next burst 60 s", async () => {
    const cap = new RaceCap(60);
    const { asked, run, at } = await behind(cap, () => new HermesRefused(429, false));
    await run(0);
    expect(asked.length).toBeGreaterThanOrEqual(4); // four in flight, every one a 429
    const first = asked.length;
    expect(cap.paused(at(29))).toBe(true);
    expect(cap.paused(at(31))).toBe(false); // 30 s, not the 240 s four answers used to make
    await run(31);
    expect(asked.length).toBeGreaterThan(first); // asked again, and refused again: the second burst
    expect(cap.paused(at(31 + 59))).toBe(true);
    expect(cap.paused(at(31 + 61))).toBe(false); // doubled once: 60 s
    expect(PAUSE_FIRST_MS).toBe(30_000);
  });
});

describe("every race the cap or a pause delays is marked and alerted", () => {
  test("a race that only met the pause (the 429 was another race's) is `deferred`, and alerted after five minutes, once", async () => {
    const cap = new RaceCap(60);
    const a = await behind(cap, () => new HermesRefused(429, false));
    const b = await behind(cap, () => null); // its service is fine: only the shared pause holds it
    await a.run(0); // the 429s and the pause (30 s)
    await b.run(5);
    const scan = scanOf(b.t.memory.race, b.t.cakeAt);
    expect(b.asked).toHaveLength(0);
    expect(scan.deferred?.since).toBe(OPEN + 45n * M + 5n);
    expect(b.t.alerts.filter((x) => x.includes(":deferred:"))).toEqual([]); // not yet five minutes
    // The service keeps answering 429 to the other race, each new burst doubling the pause (30, 60, 120, 240 s): race b never reads.
    const steps: [string, number][] = [["b", 40], ["a", 31], ["b", 70], ["a", 92], ["b", 100], ["a", 213], ["b", 220], ["b", 330]];
    for (const [who, secs] of steps.sort(([, x], [, y]) => x - y)) await (who === "a" ? a : b).run(secs);
    expect(b.asked).toHaveLength(0); // the pause held it the whole time
    const said = b.t.alerts.filter((x) => x.includes(":deferred:"));
    expect(new Set(said).size).toBe(1); // one key for the episode
    expect(b.t.details.find((d) => d.stage === "rate_limited")).toMatchObject({ runbook: "race-scan-behind", since: Number(OPEN + 45n * M + 5n) });
    expect(Number(DEFERRED_ALERT_SECS)).toBe(300);
  });

  test("a cap spent in a run marks the race, and it reads on when the window moves", async () => {
    const cap = new RaceCap(5);
    const { t, run } = await behind(cap, () => null);
    await run(0); // five requests, then the cap
    expect(scanOf(t.memory.race, t.cakeAt).deferred).not.toBeNull();
    await run(61); // the window moved: reads, then caps again
    expect(scanOf(t.memory.race, t.cakeAt).frontier).not.toBeNull();
  });
});

describe("the cap's floor", () => {
  test("a cap under 5 is refused at start with its reason; unset is the default; 5 to 600 is taken", () => {
    expect(MIN_RACE_REQUESTS_PER_MIN).toBe(5);
    expect(capFromEnv({}).perMin).toBe(DEFAULT_RACE_REQUESTS_PER_MIN);
    expect(capFromEnv({ KEEPER_RACE_REQUESTS_PER_MIN: " " }).perMin).toBe(DEFAULT_RACE_REQUESTS_PER_MIN);
    expect([5, 60, 600].map((n) => capFromEnv({ KEEPER_RACE_REQUESTS_PER_MIN: String(n) }).perMin)).toEqual([5, 60, 600]);
    for (const bad of ["1", "2", "4", "0", "-3", "2.5", "abc", "601", "1e9"])
      expect(() => capFromEnv({ KEEPER_RACE_REQUESTS_PER_MIN: bad })).toThrow(/refused.*5 to 600.*5 requests/s);
  });

  test("the cold catch-up of a 30-day race: 43,200 requests, 12 hours at the default cap", () => {
    const minutes = 30 * 24 * 60;
    expect(minutes).toBe(43_200);
    expect(minutes / DEFAULT_RACE_REQUESTS_PER_MIN / 60).toBe(12);
  });
});
