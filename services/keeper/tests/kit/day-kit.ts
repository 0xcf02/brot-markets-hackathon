/**
 * Purpose: the day walks' kit (Sprint 53's fix round, decision D27; day-walk.test.ts and day-walk-sends.test.ts): a keeper's harness on LiteSVM
 *          whose clock is the chain's, main.ts's context over it, the guess pots the walks need (an open one, a hostile one that really sends), the
 *          day's call budget armed on the harness's own transport, and `walk`: a span of chain time through `runCycle` itself, the cycle's own pace
 *          deciding when the next cycle runs, every RPC method counted by name. Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { expect, setSystemTime } from "bun:test";
import { Status } from "@brot/sdk/read";

import * as P from "../../../../tests/brot/program";
import { cakeResolveIx } from "../../../../tests/brot/questions-cake-flow";
import { joinPot } from "../../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../../tests/brot/questions-pot-kit";
import { gone } from "../../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, now, send, setTime } from "../../../../tests/brot/setup";
import { Backoff, DailyClock } from "../../src/backoff";
import { createCallBudget, IDLE_CALLS_PACE_ON, setCallBudget } from "../../src/call-budget";
import { createCakeRunner } from "../../src/cake-runner";
import { runCycle, type CycleContext } from "../../src/cycle";
import { createDirectory } from "../../src/directory";
import { waitMs } from "../../src/pace";
import { createUsdcState } from "../../src/usdc-state";
import { potKeeperOn } from "./pot-keeper";

export const PLAN_PER_DAY = 13_600;
export const DAY = 86_400n;
export const FORMATS = 0b1_0000_1111 | (1 << PotFormat.Race);
export const MEASURED = 150n * E8;
export type K = Awaited<ReturnType<typeof potKeeperOn>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Any = any;

export const methods = (calls: string[]) => calls.reduce<Record<string, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {});

/** main.ts's context over the harness: the cycle, the Cake runner (with the pots' duties) and the pots' scan. */
export function contextOf(k: K): CycleContext {
  return {
    landing: (({ dryRun: _dry, ...rest }) => rest)(k.landing),
    settle: { enabled: true, backoff: new Backoff(0, 0), claims: new DailyClock(), sweepMinLamports: 10n ** 12n, log: () => {}, usdc: createUsdcState() },
    watch: null,
    pyth: null,
    directory: createDirectory(),
    pots: k.scan,
    cake: createCakeRunner(k.deps),
  };
}

/** A world with the keeper's harness, its machine clock the chain's; `unreadable` names the pots whose claim read the node fails. */
export async function world(o: { unreadable?: Set<string>; key?: boolean; formats?: number } = {}) {
  const w = await potWorld({ formats: o.formats ?? FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => MEASURED, ...(o.key === undefined ? {} : { key: o.key }) });
  const clock = () => Number(now(w.client)) * 1_000;
  (k.deps as { nowMs?: () => number }).nowMs = clock;
  (k.deps.pot as { nowMs?: () => number }).nowMs = clock;
  const unreadable = o.unreadable ?? new Set<string>();
  k.chain.answer("getProgramAccounts", (params: Any[]) => {
    const f = params[1] as Any;
    if (f?.commitment === "confirmed" && f.minContextSlot !== undefined && f.filters?.some((x: Any) => unreadable.has(x.memcmp?.bytes)))
      throw new Error("the node cannot answer the claim's read");
    return undefined;
  });
  // LiteSVM drops bytes it has seen; a cluster's blockhash moves on, so does this.
  k.chain.answer("getLatestBlockhash", () => (w.client.svm.expireBlockhash(), undefined));
  return { w, k, unreadable };
}

/** Arms the day's call budget on the harness's transport (as main.ts's counter is the transport's): the calls of a walk are counted from here. */
export function arm(k: K, limit: number, idle = IDLE_CALLS_PACE_ON) {
  const clock = (k.deps as { nowMs: () => number }).nowMs;
  const budget = createCallBudget({ limit, nowMs: clock, idle });
  setCallBudget(k.deps.memory, budget);
  k.chain.onCall = (method) => budget.count(method);
  return budget;
}

/** Grid steps that divide the range of 100 to 200 (1e10 units) into at most 2^20 points: each is a distinct question. */
export const STEPS = [10_000n, 12_500n, 15_625n, 20_000n, 25_000n, 31_250n, 50_000n, 62_500n, 100_000n, 125_000n];

/** A guess pot of `n` guesses of 1 SOL on a grid of `step` (a distinct question for each step); its deadline `deadlineAt` when given. */
export async function guessPot(w: Any, n: number, step: bigint, deadlineAt?: bigint) {
  const people = await Promise.all(Array.from({ length: n }, () => fundedWallet(w, 10n)));
  const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, step], ...(deadlineAt ? { deadlineAt } : {}) });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  for (const [i, p] of people.entries()) expectOk(await joinPot(w, p, at, 0, 1_000_000_000n, { guess: (100n + BigInt((i * 37) % 101)) * E8 }));
  return at;
}

/** Hostile pots: each resolved first by another wallet with a wrong radius, its claim unreadable by the keeper's node; the keeper records every measure. */
export async function hostilePots(w: Any, k: K, unreadable: Set<string>, n: number, guesses: number) {
  const pots = [];
  for (let i = 0; i < n; i++) pots.push(await guessPot(w, guesses, STEPS[i]!));
  for (const at of pots) unreadable.add(at.pot);
  const deadline = pots.map((at) => readPot(w, at.pot).deadline_at as bigint).reduce((a, b) => (b > a ? b : a));
  setTime(w.client, deadline + 30n);
  expect((await k.cycle()).report.recorded).toBeGreaterThanOrEqual(n); // every measure
  for (const at of pots) expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)])); // anyone may resolve first, with a wrong radius
  return pots;
}

/** The first second of the UTC midnight after every given pot's review (a clean day to walk: its count starts at 0). */
export function cleanDayAfter(w: Any, pots: { pot: string }[]): bigint {
  const ends = pots.map((at) => readPot(w, at.pot as never).review_ends_at as bigint);
  const last = ends.reduce((a, b) => (b > a ? b : a));
  return (last / DAY + 1n) * DAY + 6n;
}

export type Walk = { cycles: number; hot: number; why: Record<string, number>; total: number; by: Record<string, number>; sends: number };

/** `seconds` of chain time from `from` through `runCycle`, the cycle's own pace (`idleMs` 40 s: the pace on; 15 s: off, or a pusher that wakes the keeper every 15 s). */
export async function walk(w: Any, k: K, ctx: CycleContext, from: bigint, o: { seconds?: number; idleMs?: number; after?: (cycle: number) => void } = {}): Promise<Walk> {
  const before = k.chain.calls.length;
  let [ms, cycles, hot] = [Number(from) * 1_000, 0, 0];
  const why: Record<string, number> = {};
  const end = ms + (o.seconds ?? 86_400) * 1_000;
  while (ms < end) {
    setSystemTime(new Date(ms));
    setTime(w.client, BigInt(Math.floor(ms / 1_000)));
    const report = await runCycle(ctx, false);
    await ctx.cake!.idle();
    cycles++;
    o.after?.(cycles);
    if (report.pace.hot !== null) [hot, why[report.pace.hot]] = [hot + 1, (why[report.pace.hot] ?? 0) + 1];
    ms += waitMs(report.pace, 15_000, o.idleMs ?? 40_000);
  }
  setSystemTime();
  const by = methods(k.chain.calls.slice(before));
  return { cycles, hot, why, by, total: Object.values(by).reduce((a, b) => a + b, 0), sends: by.sendTransaction ?? 0 };
}

export const say = (name: string, r: Walk) =>
  console.log(`${name}: ${r.total} calls a day (${r.cycles} cycles, ${r.hot} hot ${JSON.stringify(r.why)}), ${JSON.stringify(r.by)}`);

/** The pot's status and pass, for the end of a day's assertions. */
export const stateOf = (w: Any, pot: string) => {
  const p = readPot(w, pot as never);
  return { status: p.status as Status, pass: (p.guess as { pass: number }).pass, state: p.guess_state as number };
};

/** The pots whose radius is confirmed (`guess_state` 3) and that are still not closed: a confirmed pot must never be left waiting (decision D27). */
export const confirmedWaiting = (w: Any, pots: { pot: string }[]): string[] =>
  pots.filter((at) => !gone(w, at.pot as never) && readPot(w, at.pot as never).guess_state === 3).map((at) => at.pot);
