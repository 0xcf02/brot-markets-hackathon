/**
 * Purpose: the day's settings (Sprint 54, lane qs, the day's stage 1; design v2 section 0 and L4): `KEEPER_DAY_CALLS` and `KEEPER_DAY_STATE`. NO setting
 *          stops the keeper: unset it starts, and a `KEEPER_DAY_CALLS` mistyped or out of reason (`13,600`, `13_600`, `1500`) warns once and the day has no
 *          allowance (the fix round, the red team's M5). The least allowance is `GUARD` + `DUTY_CALLS` + `batchMax` + 57: 1,867 at batch 10 and 1,869
 *          at batch 12, tested at 1,866, 1,867 and 1,868 for the first and 1,868 and 1,869 for the second. The old `KEEPER_DAILY_CALLS` is read as the
 *          allowance with a warning to KEEP it (call-budget.ts still gates on that name), and the state path defaults to the race state's plus `.day`.
 * Version: 0.2.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { describe, expect, test } from "bun:test";

import { createCallDay } from "../src/call-day";
import { dayConfigFromEnv, MAX_ALLOWANCE } from "../src/day-config";
import { minAllowance } from "../src/day-props";
import { startDay } from "../src/day-wire";

describe("the settings", () => {
  test("neither set (a server whose keeper.env has not been edited yet): no allowance, no state, no throw, one warning-free config", () => {
    expect(dayConfigFromEnv({})).toEqual({ allowance: null, statePath: null, warnings: [] });
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "  ", KEEPER_DAY_STATE: "" })).toEqual({ allowance: null, statePath: null, warnings: [] });
  });
  test("the least allowance is computed from the batch: 1,867 at 10 (the default), 1,869 at 12", () => {
    expect([minAllowance(10), minAllowance(12)]).toEqual([300 + 1_500 + 67, 300 + 1_500 + 69]);
    const at = (v: string, batch: number) => dayConfigFromEnv({ KEEPER_DAY_CALLS: v }, batch).allowance;
    expect([1_866, 1_867, 1_868].map((n) => at(String(n), 10))).toEqual([null, 1_867, 1_868]);
    expect([1_868, 1_869].map((n) => at(String(n), 12))).toEqual([null, 1_869]);
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "1867" }).allowance).toBe(1_867); // the default batch is 10
  });
  test("A is a whole number from the least to 1,000,000; a typo never throws: one warning, no allowance", () => {
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "13600" })).toMatchObject({ allowance: 13_600, warnings: [] });
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: String(MAX_ALLOWANCE) }).allowance).toBe(MAX_ALLOWANCE);
    for (const bad of ["13,600", "13_600", "1500", "1.5", "abc", "-1", "0", "1e3", String(MAX_ALLOWANCE + 1)]) {
      const made = dayConfigFromEnv({ KEEPER_DAY_CALLS: bad, KEEPER_DAY_STATE: "/x/day" });
      expect([made.allowance, made.statePath, made.warnings.length]).toEqual([null, "/x/day", 1]);
      expect(made.warnings[0]).toContain("KEEPER_DAY_CALLS");
      expect(made.warnings[0]).toContain("no_allowance");
      expect(made.warnings[0]).toContain("1867"); // the rule and the figure at the default batch
    }
  });
  test("the old name is read as A with a warning, for one release, and never refused; the new name wins", () => {
    const old = dayConfigFromEnv({ KEEPER_DAILY_CALLS: "12000" });
    expect([old.allowance, old.warnings.length]).toEqual([12_000, 1]);
    const small = dayConfigFromEnv({ KEEPER_DAILY_CALLS: "1000" }); // runs today (call-budget.ts's floor is 1,000)
    expect([small.allowance, small.warnings.length]).toEqual([null, 1]);
    expect(dayConfigFromEnv({ KEEPER_DAY_CALLS: "9300", KEEPER_DAILY_CALLS: "12000" })).toMatchObject({ allowance: 9_300, warnings: [] });
    // red team M4 (proof P5): the warning must not tell a person to rename it: call-budget.ts still reads ONLY that name and gates on it
    expect(old.warnings[0]).toContain("KEEP");
    expect(old.warnings[0]).not.toMatch(/rename/i);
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
