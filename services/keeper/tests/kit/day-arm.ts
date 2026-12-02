/**
 * Purpose: the walks' kit arms the keeper's day (Sprint 54, lane qs, the keeper's day, stage 1): the day wired over the harness transport as main.ts wires it
 *          (six lane clients, a day file that exists, Sprint 53's budget fed by the lanes, a tally of every call by lane that survives the day's rolls), and
 *          `contextOf`, main.ts's cycle context over the harness (the cycle, the Cake runner with the pots' duties, the pots' scan) carrying that day.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Backoff, DailyClock } from "../../src/backoff";
import { callBudgetOf } from "../../src/call-budget";
import type { Lanes } from "../../src/call-day";
import { createCakeRunner } from "../../src/cake-runner";
import type { DayConfig } from "../../src/day-config";
import type { FileIo } from "../../src/day-file";
import type { CycleContext } from "../../src/cycle";
import { createDirectory } from "../../src/directory";
import { startDay, type Day, type LaneClients } from "../../src/day-wire";
import { createUsdcState } from "../../src/usdc-state";
import type { potKeeperOn } from "./pot-keeper";

type K = Awaited<ReturnType<typeof potKeeperOn>>;
export const PLAN_PER_DAY = 13_600;

/** How a walk arms its day (day-wire.ts's `startDay`): the allowance, the file (a path of its own by default; null: none), an injected file, the lanes' clients. */
export type DayArms = {
  allowance?: number | null;
  statePath?: string | null;
  io?: FileIo;
  lanes?: (lanes: LaneClients) => LaneClients;
  /** The machine's clock for the day (default: the chain's, as the walk moves it); a test steps it. */
  nowMs?: (chainMs: () => number) => number;
};

/** The day of a context `contextOf` built. */
export const dayOfCtx = (ctx: CycleContext): Day => ctx.day as unknown as Day;
/** Every call the context's six clients counted since the day was wired, by lane, across the day's rolls (the day's own count starts again at a roll). */
const tallies = new WeakMap<object, Lanes>();
export const talliedBy = (ctx: CycleContext): Lanes => ({ ...tallies.get(ctx.day as object)! });
/** The day `world()` wired for each harness: its F client is the harness's own `chain.rpc` from the start, so what the setup's calls cached (a rent) is warm. */
export const standing = new WeakMap<object, Day>();

/**
 * The keeper's day armed over the harness transport as main.ts arms it: six lane clients (the machine clock the chain's), Sprint 53's budget fed by them
 * (late-bound: `arm` may come after), a day file that exists, and a tally of every call by lane that survives the day's rolls.
 */
export function wire(k: K, arms: DayArms): Day {
  const chainMs = (k.deps as { nowMs: () => number }).nowMs;
  const config: DayConfig = {
    allowance: arms.allowance === undefined ? PLAN_PER_DAY : arms.allowance,
    statePath: arms.statePath === undefined ? join(mkdtempSync(join(tmpdir(), "day-kit-")), "day.json") : arms.statePath,
    warnings: [],
  };
  const tally: Lanes = { F: 0, W: 0, N: 0, D: 0, P: 0, Q: 0 };
  const budget = { count: (method: string) => callBudgetOf(k.deps.memory).count(method), take: () => null };
  const wired = startDay({
    ...{ config, transport: k.chain.transport as never, cluster: "devnet", cycleMs: 15_000, batchMax: 10, io: arms.io },
    ...{ nowMs: arms.nowMs ? () => arms.nowMs!(chainMs) : chainMs, tap: (lane: keyof Lanes) => void (tally[lane] += 1), also: budget },
  });
  tallies.set(wired, tally);
  return wired;
}

/**
 * main.ts's context over the harness: the cycle, the Cake runner (with the pots' duties) and the pots' scan, with the keeper's day armed. With no `arms`
 * it is the day `world()` wired (so its F client is the one the setup used); with `arms` it is a day of its own (a file in a state, a stepped clock,
 * a misrouted lane), compared with another built the same way.
 */
export function contextOf(k: K, arms: DayArms = {}): CycleContext {
  const wired = Object.keys(arms).length === 0 ? (standing.get(k) ?? wire(k, arms)) : wire(k, arms);
  const lanes = arms.lanes ? arms.lanes(wired.lanes) : wired.lanes;
  return {
    landing: { ...(({ dryRun: _dry, ...rest }) => rest)(k.landing), rpc: lanes.F, lanes },
    day: wired,
    settle: { enabled: true, backoff: new Backoff(0, 0), claims: new DailyClock(), sweepMinLamports: 10n ** 12n, log: () => {}, usdc: createUsdcState() },
    watch: null,
    pyth: null,
    directory: createDirectory(),
    pots: k.scan,
    cake: createCakeRunner(k.deps),
  };
}
