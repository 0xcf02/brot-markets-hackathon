/**
 * Purpose: the first fix round of Sprint 54's keeper day (lane qs, stage 1), item 8 (the red team's L3, the coordinator's S5): the day's calls inside the
 *          cycle and the loop are guarded. A day whose `observeHead`, `seen`, `cycleDone` and F read all THROW leaves the keeper's cycles as they are: the
 *          same calls in the same lanes as a plain day over the same three cycles, each place logged once as `day-error`, never the cycle's own
 *          `cycle-error`.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, fix round)
 */
import { describe, expect, test } from "bun:test";

import type { KeeperConfig } from "../src/config";
import type { CycleContext } from "../src/cycle";
import { forgetTold, guardDay } from "../src/day-guard";
import { startDay } from "../src/day-wire";
import type { KeeperState } from "../src/health";
import { mainLoop } from "../src/main-loop";
import { createPokeWait } from "../src/pace";
import { keeperContext, keeperWorld } from "./kit/settle-world";

const boom = () => {
  throw new Error("the day is broken");
};
async function run(broken: boolean) {
  const kw = await keeperWorld();
  let ms = 1_000_000_000;
  const wired = startDay({ config: { allowance: 13_600, statePath: null, warnings: [] }, transport: kw.chain.transport as never, cluster: "local", cycleMs: 15_000, batchMax: 10, nowMs: () => ms });
  const base = keeperContext(kw);
  const day = broken ? { ...wired, observeHead: boom, seen: boom, cycleDone: boom, day: { ...wired.day, fCalls: boom } } : wired;
  const ctx: CycleContext = { ...base, landing: { ...base.landing, rpc: wired.rpc, lanes: wired.lanes }, day: day as never };
  const state: KeeperState = { cluster: "local", startedAt: "t0", cycles: 0, last: null, lastError: null };
  const lines: string[] = [];
  const real = console.log;
  console.log = (line: string) => void lines.push(String(line));
  try {
    await mainLoop({
      ...{ config: { cycleMs: 15_000, pace: null, dryRun: false, solFloorLamports: 0n } as unknown as KeeperConfig, state, cycle: ctx, pokes: createPokeWait(), alerter: { alert: () => true }, allowed: () => true },
      day: day as never,
      now: () => ms,
      wait: async (_f, target) => void (ms += target),
      stop: () => state.cycles >= 3,
    });
  } finally {
    console.log = real;
  }
  return { state, lanes: wired.day.lanes(), used: wired.day.used(), lines };
}

describe("a day that throws never ends a cycle", () => {
  test("three cycles: the same calls in the same lanes as a plain day; each place told once, no cycle-error", async () => {
    forgetTold();
    const plain = await run(false);
    forgetTold();
    const broken = await run(true);
    expect([broken.state.cycles, broken.state.lastError]).toEqual([3, null]);
    expect(broken.lanes).toEqual(plain.lanes);
    expect(broken.used).toBe(plain.used);
    expect(broken.used).toBeGreaterThan(0);
    expect(broken.lines.some((l) => l.includes('"cycle-error"'))).toBe(false);
    const told = broken.lines.filter((l) => l.includes('"day-error"')).map((l) => (JSON.parse(l) as { place: string }).place).sort();
    expect(told).toEqual(["cycle", "loop-after", "loop-before"]); // once each, over three cycles
    expect(plain.lines.some((l) => l.includes('"day-error"'))).toBe(false);
  });
  test("guardDay: returns the run's value, or the fallback after one told throw per place", () => {
    forgetTold();
    const heard: string[] = [];
    const tell = ((event: string, fields: { place: string }) => void heard.push(`${event}:${fields.place}`)) as never;
    expect(guardDay("a", () => 7, 0, tell)).toBe(7);
    expect([guardDay("a", boom, 0, tell), guardDay("a", boom, 0, tell), guardDay("b", boom, 1, tell)]).toEqual([0, 0, 1]);
    expect(heard).toEqual(["day-error:a", "day-error:b"]);
  });
});
