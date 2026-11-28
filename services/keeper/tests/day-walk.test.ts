/**
 * Purpose: what a keeper costs the free RPC plan in a WHOLE DAY, COUNTED by walking a day through `runCycle` itself (Sprint 53, lane qs; the delta
 *          red team's H1 and I2), on LiteSVM with the binary: the cycle's own pace decides when the next cycle runs (`waitMs` of its report), the machine
 *          clock and the chain clock move together, the Cake runner runs after each cycle (so the pace sees its last report), and every RPC method the
 *          keeper calls is counted by name. Three scenarios, each asserted against the plan's 13,600 calls a day for EVERY service:
 *          (a) pot formats switched on and no pot; (b) ONE guess pot after a hostile first claim, waiting at its daily bound (the delta's
 *          counted case: about 13,900 a day before the fix, hot at 15 s and listed every minute); (c) the worst mix this keeper can hold: (b) and a
 *          30-day race open beside it (a pot of a format whose duties follow no moment, hot for its whole life before the fix: 11,520 reads a day).
 *          With the pace off (KEEPER_PACE unset, the cycle every 15 s) the head batch alone is 5,760 reads: the figures are given for both.
 * Version: 0.1.0
 * Sprint:  53 (lane qs). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, setSystemTime, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { FEEDS, onGrid } from "../../../tests/brot/questions-cake-kit";
import { installLive, raceAsk } from "../../../tests/brot/questions-new-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { expectOk, fundedWallet, now, send, setTime } from "../../../tests/brot/setup";
import { Backoff, DailyClock } from "../src/backoff";
import { createCakeRunner } from "../src/cake-runner";
import { runCycle, type CycleContext } from "../src/cycle";
import { createDirectory } from "../src/directory";
import { noteSends, PASS_SENDS_PER_DAY } from "../src/guess-budget";
import { waitMs } from "../src/pace";
import { createUsdcState } from "../src/usdc-state";
import { potKeeperOn } from "./kit/pot-keeper";
import { hermesByHex } from "./kit/race-fixture";

const PLAN_PER_DAY = 13_600;
const GUESS_FORMATS = 0b1_0000_1111;
const FORMATS = GUESS_FORMATS | (1 << PotFormat.Race);
const MEASURED = 150n * E8;
const GUESSES: [bigint, bigint][] = [[140n, 1n], [150n, 1n], [155n, 1n], [190n, 5n], [100n, 5n]];
const DAY = 86_400n;

type K = Awaited<ReturnType<typeof potKeeperOn>>;
/** The shape of each `getProgramAccounts` the keeper asked (its data size and whether it named an account), for the counted day. */
const gpa: string[] = [];
const methods = (calls: string[]) => calls.reduce<Record<string, number>>((m, c) => ({ ...m, [c]: (m[c] ?? 0) + 1 }), {});

/** main.ts's context over the harness: the cycle, the Cake runner (with the pots' duties) and the pots' scan. */
function contextOf(k: K): CycleContext {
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

/** A world with the keeper's harness on the real clock (the day walk moves the machine clock and the chain's together). */
async function world() {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => MEASURED });
  // The machine's clock IS the chain's (as on a cluster, to the second): the keeper's back-offs are stamped with it, in the setup and in the walk.
  const clock = () => Number(now(w.client)) * 1_000;
  (k.deps as { nowMs?: () => number }).nowMs = clock;
  (k.deps.pot as { nowMs?: () => number }).nowMs = clock;
  k.chain.answer("getProgramAccounts", (params: unknown[]) => {
    const f = (params[1] as { filters?: { dataSize?: number | bigint; memcmp?: unknown }[] } | undefined)?.filters ?? [];
    const named = f.map((x) => String((x.memcmp as { bytes?: string } | undefined)?.bytes ?? "")).find((b) => b.length >= 32); // an address
    gpa.push(`size ${f.find((x) => x.dataSize !== undefined)?.dataSize ?? "-"}${named ? ` of ${named}` : ""}`);
    return undefined;
  });
  return { w, k };
}

/** A guess pot, five guesses, a hostile first claim of US$40 by another wallet, driven to its second pass with today's bound spent. */
async function hostilePotAtItsBound(w: Awaited<ReturnType<typeof world>>["w"], k: K) {
  const people = await Promise.all(GUESSES.map(() => fundedWallet(w, 1_000n)));
  const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, E8] });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  for (const [i, p] of people.entries())
    expectOk(await joinPot(w, p, at, 0, GUESSES[i]![1] * 1_000_000_000n, { guess: GUESSES[i]![0] * E8 }));
  const deadline = readPot(w, at.pot).deadline_at as bigint;
  setTime(w.client, deadline + 30n);
  await k.cycle(); // the measure
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)])); // anyone may resolve first, with a wrong radius
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  noteSends(k.deps.memory, at.pot, (readPot(w, at.pot).review_ends_at as bigint) + 1n, PASS_SENDS_PER_DAY);
  for (let i = 0; i < 12; i++) {
    await k.cycle();
    w.client.svm.expireBlockhash();
  }
  expect(readPot(w, at.pot).status).toBe(Status.InReview);
  expect(readPot(w, at.pot).guess_state).toBe(1); // a later pass is running: counted, held by the day's bound
  const pass = (readPot(w, at.pot).guess as { pass: number }).pass;
  expect(pass).toBeGreaterThanOrEqual(2);
  return { at, pass };
}

/** One UTC day from its first second, the cycle's own pace and clock: every RPC method called, counted. */
async function walkDay(w: Awaited<ReturnType<typeof world>>["w"], k: K, ctx: CycleContext, from: bigint, pace: boolean) {
  const before = k.chain.calls.length;
  gpa.length = 0;
  let [ms, cycles, hot] = [Number(from) * 1_000, 0, 0];
  const end = ms + 86_400_000;
  while (ms < end) {
    setSystemTime(new Date(ms));
    setTime(w.client, BigInt(Math.floor(ms / 1_000)));
    const report = await runCycle(ctx, false);
    await ctx.cake!.idle();
    cycles++;
    if (report.pace.hot !== null) hot++;
    ms += pace ? waitMs(report.pace, 15_000, 40_000) : 15_000;
  }
  setSystemTime();
  const by = methods(k.chain.calls.slice(before));
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  return { cycles, hot, total, by, gpa: methods(gpa) };
}

const say = (name: string, r: Awaited<ReturnType<typeof walkDay>>) =>
  console.log(`${name}: ${r.total} calls a day (${r.cycles} cycles, ${r.hot} hot), ${JSON.stringify(r.by)}, listings ${JSON.stringify(r.gpa)}`);

describe("a whole day through runCycle, every RPC call counted against the plan's 13,600", () => {
  test("(a) pot formats on and no pot: the head batch and the hourly discovery", async () => {
    const { w, k } = await world();
    const ctx = contextOf(k);
    const on = await walkDay(w, k, ctx, 1_900_000_000n, true);
    say("no pot, pace on", on);
    expect(on.total).toBeLessThan(PLAN_PER_DAY);
    expect(on.by.getMultipleAccounts).toBeLessThanOrEqual(2_200); // 86,400 / 40 s
    expect(on.by.sendTransaction ?? 0).toBe(0);
    const off = await walkDay(w, k, ctx, 1_900_086_400n, false);
    say("no pot, pace off", off);
    expect(off.total).toBeLessThan(PLAN_PER_DAY);
  }, 300_000);

  test("(b) one guess pot after a hostile first claim, waiting at its daily bound: quiet until midnight, nothing listed, nothing sent", async () => {
    const { w, k } = await world();
    const { at } = await hostilePotAtItsBound(w, k);
    const midnight = ((w.client.svm.getClock().unixTimestamp as bigint) / DAY + 1n) * DAY + 1n;
    noteSends(k.deps.memory, at.pot, midnight, PASS_SENDS_PER_DAY); // the day's bound is spent again the whole of that day
    const ctx = contextOf(k);
    const on = await walkDay(w, k, ctx, midnight, true);
    say("hostile pot at its bound, pace on", on);
    expect(on.total).toBeLessThan(PLAN_PER_DAY);
    expect(on.total).toBeLessThan(3_000); // 2,160 head reads, 144 pot reads at the quiet cadence, the discoveries
    expect(on.by.sendTransaction ?? 0).toBe(0);
    expect(Object.keys(on.gpa).filter((g) => g.includes(at.pot))).toEqual([]); // not one listing of the pot's joins or entries
    expect(on.hot).toBe(0);
    // The old pace, emulated: the runner gives the cycle no report and no word of what waits (what `cycle.ts` did before Sprint 53).
    const old = { ...ctx, cake: { ...ctx.cake!, last: () => null, waiting: () => null } } as CycleContext;
    noteSends(k.deps.memory, at.pot, midnight + DAY, PASS_SENDS_PER_DAY);
    const before = await walkDay(w, k, old, midnight + DAY, true);
    say("the same pot with the OLD pace (no report, no waiting), pace on", before);
    expect(before.total).toBeGreaterThan(11_000); // hot at 15 s for the day: 5,760 head reads and 5,760 pot reads
    noteSends(k.deps.memory, at.pot, midnight + 2n * DAY, PASS_SENDS_PER_DAY);
    const off = await walkDay(w, k, ctx, midnight + 2n * DAY, false);
    say("hostile pot at its bound (the next day), pace OFF (the head batch alone is 5,760)", off);
    expect(off.total).toBeLessThan(PLAN_PER_DAY);
  }, 600_000);

  test("(c) the worst mix: the pot at its bound and a 30-day race open beside it", async () => {
    const { w, k } = await world();
    const { at } = await hostilePotAtItsBound(w, k);
    const start = ((w.client.svm.getClock().unixTimestamp as bigint) / DAY + 1n) * DAY + 1n;
    setTime(w.client, start);
    noteSends(k.deps.memory, at.pot, start, PASS_SENDS_PER_DAY);
    const feeds = ["BTC", "SOL"] as const;
    const live = await installLive(w, [...feeds]);
    const raceDeadline = onGrid(start + 20n * DAY);
    const race = await openPot(w, raceAsk(raceDeadline, { feeds, targets: [100_000n * E8, 140n * E8] }), "paid", { extra: live });
    expectOk(race.sent);
    const service = hermesByHex((hex) => (hex === FEEDS.BTC.id ? 85_000n * E8 : 120n * E8)); // below both targets: no touch
    k.deps.price = { hermes: service.client } as never;
    const ctx = contextOf(k);
    const mix = await walkDay(w, k, ctx, start, true);
    say("pot at its bound + open 20-day race, pace on", mix);
    expect(mix.total).toBeLessThan(PLAN_PER_DAY);
    expect(mix.by.sendTransaction ?? 0).toBe(0);
    expect(Object.keys(mix.gpa).filter((g) => g.includes(at.pot) || g.includes(race.pot))).toEqual([]);
    expect(mix.hot).toBe(0); // the open race is polled, never hot (it was hot for its whole life)
    noteSends(k.deps.memory, at.pot, start + DAY, PASS_SENDS_PER_DAY); // the next day's bound is spent too
    const off = await walkDay(w, k, ctx, start + DAY, false); // KEEPER_PACE off: a cycle every 15 s whatever it found
    say("pot at its bound + open 20-day race, pace OFF (the head batch alone is 5,760)", off);
    expect(off.total).toBeLessThan(PLAN_PER_DAY);
  }, 900_000);
});
