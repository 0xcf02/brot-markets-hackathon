/**
 * Purpose: the races' rate cap and 429 back-off on Pyth's service (src/race-cap.ts; Sprint 52, lane qs): a catch-up never makes more
 *          requests a minute than the setting says and stops quietly (nothing stuck, no alert, the frontier stays); a 429 pauses every
 *          request for 30 s, doubling for each 429 in a row, and the scan goes on from its frontier when the service answers; a long
 *          pause is still alerted as a stuck read after five minutes; the setting is read from the environment without ever throwing.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { HermesRefused } from "../src/pyth-hermes";
import { capFromEnv, DEFAULT_RACE_REQUESTS_PER_MIN, PAUSE_FIRST_MS, RaceCap } from "../src/race-cap";
import { touchTasks } from "../src/race-duty";
import { scanOf } from "../src/race-state";
import { hermesOf, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
const flat = () => 1n; // never near a target: a scan with no touch
const ready = async (perMin: number, fail: (m: bigint) => Error | null = () => null) => {
  const { client, asked } = hermesOf(flat, fail);
  const t = await taskOf(race(), OPEN + 25n * M, client);
  t.memory.raceCap = new RaceCap(perMin);
  const clock = { ms: 1_000_000 };
  t.task.deps.nowMs = () => clock.ms;
  // One run at `secs` seconds after the start: the chain's time and the machine's both move.
  const run = (secs: number) => {
    clock.ms = 1_000_000 + secs * 1_000;
    (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = OPEN + 25n * M + BigInt(secs);
    t.task.nowMs = clock.ms;
    return touchTasks(t.task, clock.ms + 60_000);
  };
  return { t, asked, run };
};

describe("the races' request cap", () => {
  test("a catch-up stops at the cap, quietly, and goes on when the minute is over", async () => {
    const { t, asked, run } = await ready(5);
    await run(0);
    expect(asked).toHaveLength(5);
    const scan = scanOf(t.memory.race, t.cakeAt);
    expect(scan.frontier).toBe(OPEN + 4n * M);
    expect([scan.stuck, t.alerts, t.report.failed]).toEqual([null, [], 0]);
    await run(30); // the same minute: nothing more is asked
    expect(asked).toHaveLength(5);
    await run(61); // the first five have left the window
    expect(asked).toHaveLength(10);
    expect(scanOf(t.memory.race, t.cakeAt).frontier).toBe(OPEN + 9n * M);
  });

  test("a hole's probe goes through the same cap", async () => {
    const { t, asked, run } = await ready(3, (m) => (m === OPEN + 1n * M ? new HermesRefused(404, false) : null));
    await run(0);
    expect(asked.length).toBeLessThanOrEqual(3);
    expect(scanOf(t.memory.race, t.cakeAt).stuck).toBeNull();
  });

  test("the setting: a whole number from 5 to 600, unset is the default (anything else is refused: race-fixround.test.ts)", () => {
    expect(capFromEnv({ KEEPER_RACE_REQUESTS_PER_MIN: "20" }).perMin).toBe(20);
    for (const unset of [undefined, ""])
      expect(capFromEnv({ KEEPER_RACE_REQUESTS_PER_MIN: unset }).perMin).toBe(DEFAULT_RACE_REQUESTS_PER_MIN);
  });
});

describe("the 429 back-off", () => {
  test("a 429 pauses every request for 30 s, a second one in a row for 60 s, and one answer ends the run of them", async () => {
    let limited = true;
    const { t, asked, run } = await ready(60, () => (limited ? new HermesRefused(429, false) : null));
    await run(0);
    expect(asked).toHaveLength(1); // one request, one 429 (a catch-up of four at a time would stop at the first)
    expect(scanOf(t.memory.race, t.cakeAt).stuck?.why).toContain("429");
    await run(10);
    await run(29);
    expect(asked).toHaveLength(1); // the pause: nothing reaches the service
    await run(31); // the pause is over: asked again, and refused again
    expect(asked).toHaveLength(2);
    await run(31 + 59);
    expect(asked).toHaveLength(2); // the second pause is twice as long
    limited = false;
    await run(31 + 61);
    const scan = scanOf(t.memory.race, t.cakeAt);
    expect(scan.stuck).toBeNull(); // the service answered: the scan went on from its frontier
    expect(scan.frontier).not.toBeNull();
    // and the run of 429s is over: the next 429 pauses for 30 s again, not 120 s
    limited = true;
    await run(31 + 62 + 60);
    const before = asked.length;
    await run(31 + 62 + 60 + Number(PAUSE_FIRST_MS / 1_000) + 1);
    expect(asked.length).toBeGreaterThan(before);
  });

  test("a pause that lasts is still said as a stuck read after five minutes", async () => {
    const { t, asked, run } = await ready(60, () => new HermesRefused(429, false));
    await run(0);
    for (let s = 10; s <= 330; s += 10) await run(s);
    expect(asked.length).toBeLessThan(10); // 30, 60, 120 and 240 s pauses: a few requests in all
    // The duty says it every run once five minutes have passed; the cycle's own de-duplication (one key) makes it one alert.
    expect(new Set(t.alerts.filter((a) => a.includes(":stuck:"))).size).toBe(1);
    expect(t.details.find((d) => d.stage === "stuck")?.why).toContain("429");
  });
});
