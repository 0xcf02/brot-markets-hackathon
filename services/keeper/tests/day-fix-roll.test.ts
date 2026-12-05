/**
 * Purpose: the first fix round of Sprint 54's keeper day (lane qs, stage 1): (1) a roll inside a cycle must not make that cycle's F calls negative, so
 *          the loop counts F in a total the roll does not zero (`fCalls`), proved through the real loop across UTC midnight; (2) a file with a negative,
 *          non-finite or out-of-reason value is `state_lost`, as a corrupt one; (3) a stored `r` is written back only from a measurement, so a keeper
 *          restarted every ten minutes still measures (the differential's M2, proof stale-r).
 * Version: 0.1.0
 * Sprint:  54 (lane qs, fix round)
 */
import { describe, expect, test } from "bun:test";

import { createCallDay, emptyLanes } from "../src/call-day";
import { readBoot, parseDayFile, FILE_VERSION } from "../src/day-file";
import { DAY_MS, DAY_PROPS as P } from "../src/day-props";
import { mainLoop } from "../src/main-loop";
import { createPokeWait } from "../src/pace";
import { startDay } from "../src/day-wire";
import type { KeeperConfig } from "../src/config";
import type { CycleContext } from "../src/cycle";
import type { KeeperState } from "../src/health";
import { keeperContext, keeperWorld, setClockTo } from "./kit/settle-world";
import { CLUSTER, D, PROGRAM, T0 } from "./kit/day-life";

const quiet = async <T>(run: () => Promise<T>): Promise<T> => {
  const real = console.log;
  console.log = () => {};
  try {
    return await run();
  } finally {
    console.log = real;
  }
};

describe("(1) a roll inside a cycle: the cycle's F is counted in a total the roll does not zero", () => {
  test("pure: fCalls survives the roll and `used`/lanes do not", () => {
    const clock = { ms: D * DAY_MS + 100 };
    const day = createCallDay({ allowance: 13_600, nowMs: () => clock.ms, cycleMs: 15_000, batchMax: 10 });
    day.observeHead(clock.ms / 1_000);
    for (let i = 0; i < 40; i++) day.count("F", "getMultipleAccounts");
    clock.ms = (D + 1) * DAY_MS + 3_000;
    expect(day.observeHead(clock.ms / 1_000)).toBe(true);
    for (let i = 0; i < 3; i++) day.count("F", "getMultipleAccounts");
    expect([day.lanes().F, day.used(), day.fCalls()]).toEqual([3, 3, 43]);
  });
  test("through the real loop across UTC midnight: no cycle's F is negative, `r` stays at what was counted", async () => {
    const kw = await keeperWorld();
    const midnight = BigInt((D + 1) * 86_400);
    let ms = Number(midnight - 40n) * 1_000;
    setClockTo(kw, BigInt(ms / 1_000));
    const wired = startDay({ config: { allowance: 13_600, statePath: null, warnings: [] }, transport: kw.chain.transport as never, cluster: "local", cycleMs: 15_000, batchMax: 10, nowMs: () => ms });
    const base = keeperContext(kw);
    const ctx: CycleContext = { ...base, landing: { ...base.landing, rpc: wired.rpc, lanes: wired.lanes }, day: wired };
    const heard: number[] = [];
    const spy = { day: wired.day, cycleDone: (c: { f: number; askedMs: number; spanMs: number }) => (heard.push(c.f), wired.cycleDone(c)) };
    const state: KeeperState = { cluster: "local", startedAt: "t0", cycles: 0, last: null, lastError: null };
    const days: number[] = [];
    await quiet(() =>
      mainLoop({
        ...{ config: { cycleMs: 15_000, pace: null, dryRun: false, solFloorLamports: 0n } as unknown as KeeperConfig, state, cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true, day: spy },
        now: () => ms,
        wait: async (_f, target) => {
          days.push(wired.day.day());
          ms += target;
          setClockTo(kw, BigInt(Math.floor(ms / 1_000)));
        },
        stop: () => state.cycles >= 8,
      }),
    );
    expect(days[0]).toBe(D); // it began before midnight...
    expect(days.at(-1)).toBe(D + 1); // ...and the roll happened inside a cycle
    expect(heard.length).toBe(8);
    expect(heard.every((f) => f >= 0)).toBe(true);
    expect(heard.reduce((a, b) => a + b, 0)).toBe(wired.day.fCalls());
  });
});

const file = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ version: FILE_VERSION, program: PROGRAM, cluster: CLUSTER, day: D, used: 0, lanes: emptyLanes(), r: null, rAtMs: null, skewAtRollMs: null, writtenAtMs: T0, bootAtMs: T0, shortLives: 0, cleanStop: true, ...over });
const parsed = (over: Record<string, unknown>) => parseDayFile(file(over), PROGRAM, CLUSTER);

describe("(2) a file that parses but holds a value out of reason is `state_lost`", () => {
  test("the good file parses, with an `r` in reason", () => {
    expect(parsed({})).not.toBeNull();
    expect(parsed({ r: 0.1333, rAtMs: T0 })?.r).toBe(0.1333);
    expect(parsed({ r: 0 })).not.toBeNull();
  });
  for (const [name, over] of [
    ["a negative r (proof P4's -3.01)", { r: -3.01, rAtMs: T0 }],
    ["an r of 1e308 (an infinite pad)", { r: 1e308, rAtMs: T0 }],
    ["an r above R_MAX", { r: P.R_MAX + 0.01, rAtMs: T0 }],
    ["an r that is a string", { r: "0.1" }],
    ["a negative used", { used: -1 }],
    ["a used over the cap", { used: P.FILE_MAX_CALLS + 1, lanes: { ...emptyLanes(), F: P.FILE_MAX_CALLS + 1 } }],
    ["a negative lane", { used: 4, lanes: { ...emptyLanes(), F: 9, W: -5 } }],
    ["lanes that do not add up to used", { used: 100, lanes: { ...emptyLanes(), F: 50 } }],
  ] as const)
    test(`${name}: refused, so the boot says lost`, () => {
      expect(parsed(over)).toBeNull();
      expect(readBoot(file(over), { program: PROGRAM, cluster: CLUSTER, nowMs: T0 + 1_000 })).toEqual({ state: "lost", why: "unreadable" });
    });
});

describe("(3) a stored `r` is written back only from a measurement (the differential's M2)", () => {
  const make = () => {
    const clock = { ms: D * DAY_MS + 12 * 3_600_000 };
    return { clock, day: createCallDay({ allowance: 13_600, nowMs: () => clock.ms, cycleMs: 15_000, batchMax: 10 }) };
  };
  test("a stored r 800 s old, three cycles later it is still 800 s old plus the time passed: it was not renewed", () => {
    const { day, clock } = make();
    const t0 = clock.ms;
    day.restore({ day: D, used: 0, lanes: emptyLanes(), r: 0.01, rAtMs: t0 - 800_000, skewAtRollMs: 0 }, 0);
    for (let i = 0; i < 3; i++) {
      clock.ms += 40_000;
      day.cycleDone({ f: 5, askedMs: 40_000, spanMs: 40_000 });
    }
    const snap = day.snapshot();
    expect([snap.r, clock.ms - snap.rAtMs!]).toEqual([0.01, 800_000 + 120_000]);
  });
  test("a stored r past 900 s is no longer trusted: R_BOOT, not measured; at 20 cycles it is measured and stored", () => {
    const { day, clock } = make();
    day.restore({ day: D, used: 0, lanes: emptyLanes(), r: 0.01, rAtMs: clock.ms - 1_000_000, skewAtRollMs: 0 }, 0);
    expect(day.rate()).toEqual({ r: P.R_BOOT, measured: false });
    for (let i = 0; i < P.RATE_CYCLES; i++) {
      clock.ms += 40_000;
      day.cycleDone({ f: 1, askedMs: 40_000, spanMs: 40_000 });
    }
    expect(day.snapshot()).toMatchObject({ r: 1 / 40, rAtMs: clock.ms });
  });
});
