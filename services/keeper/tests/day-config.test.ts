/**
 * Purpose: the day's settings (Sprint 54, lane qs, the day's stage 1; design v2 section 0 and L4): `KEEPER_DAY_CALLS` and `KEEPER_DAY_STATE`. UNSET never
 *          stops the keeper (the start with neither set), a new setting out of reason is refused, the old `KEEPER_DAILY_CALLS` is read as the allowance
 *          with a warning and never refused, and the state path defaults to the race state's with `.day` added.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { createCallDay } from "../src/call-day";
import { dayConfigFromEnv, MAX_ALLOWANCE } from "../src/day-config";
import { MIN_ALLOWANCE } from "../src/day-props";
import { startDay } from "../src/day-wire";

describe("the settings", () => {
  test("neither set (a server whose keeper.env has not been edited yet): no allowance, no state, no throw, one warning-free config", () => {
    expect(dayConfigFromEnv({})).toEqual({ allowance: null, statePath: null, warnings: [] });
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "  ", KEEPER_DAY_STATE: "" })).toEqual({ allowance: null, statePath: null, warnings: [] });
  });
  test("A is a whole number from the least the arithmetic can hold (1,867) to 1,000,000; anything else is refused", () => {
    expect(MIN_ALLOWANCE).toBe(300 + 1_500 + 69);
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "13600" }).allowance).toBe(13_600);
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: String(MIN_ALLOWANCE) }).allowance).toBe(MIN_ALLOWANCE);
    for (const bad of ["1866", "1.5", "abc", "-1", String(MAX_ALLOWANCE + 1)])
      expect(() => dayConfigFromEnv({ KEEPER_DAY_CALLS: bad })).toThrow("KEEPER_DAY_CALLS");
  });
  test("the old name is read as A with a warning, for one release, and never refused; the new name wins", () => {
    const old = dayConfigFromEnv({ KEEPER_DAILY_CALLS: "12000" });
    expect([old.allowance, old.warnings.length]).toEqual([12_000, 1]);
    const small = dayConfigFromEnv({ KEEPER_DAILY_CALLS: "1000" }); // runs today (call-budget.ts's floor is 1,000)
    expect([small.allowance, small.warnings.length]).toEqual([null, 1]);
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "9300", KEEPER_DAILY_CALLS: "12000" })).toMatchObject({ allowance: 9_300, warnings: [] });
  });
  test("the state path: KEEPER_DAY_STATE, else the race state's with .day, else none", () => {
    expect(dayConfigFromEnv({ KEEPER_DAY_STATE: "/var/lib/keeper/day.json", KEEPER_RACE_STATE: "/x/race" }).statePath).toBe("/var/lib/keeper/day.json");
    expect(dayConfigFromEnv({ KEEPER_RACE_STATE: "/x/race.json" }).statePath).toBe("/x/race.json.day");
    expect(dayConfigFromEnv({}).statePath).toBeNull();
  });
});

describe("the start with neither set", () => {
  test("the day starts, counts in memory, says no_allowance and no_state, and shuts nothing", () => {
    const answered: string[] = [];
    const wired = startDay({
      config: dayConfigFromEnv({}),
      transport: (async ({ payload }: { payload: unknown }) => (answered.push((payload as { method: string }).method), { jsonrpc: "2.0", id: 1, result: 7 })) as never,
      cluster: "devnet",
      cycleMs: 15_000,
      batchMax: 10,
    });
    expect(wired.day.status()).toMatchObject({ allowance: null, t: null, used: 0, words: ["no_allowance", "no_state"] });
    expect(wired.file.current).toBeNull();
    expect(() => wired.stop()).not.toThrow();
    expect(typeof createCallDay).toBe("function");
  });
});
