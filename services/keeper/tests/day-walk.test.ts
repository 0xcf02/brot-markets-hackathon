/**
 * Purpose: what a keeper costs the free RPC plan in a WHOLE DAY when it SENDS NOTHING, COUNTED by walking a day through `runCycle` itself (Sprint 53,
 *          lane qs; the delta red team's H1 and I2; the fix round's H1, decision D27), on LiteSVM with the binary: the cycle's own pace decides when the
 *          next cycle runs (`waitMs` of its report), the machine clock and the chain clock move together, the Cake runner runs after each cycle, and every
 *          RPC method the keeper calls is counted by name and ASSERTED (`toEqual`, not printed). Scenarios, each against the plan's 13,600 calls a day for
 *          EVERY service: (a) pot formats on and no pot; (b) ONE guess pot after a hostile first claim, waiting at its daily bound (the delta's counted
 *          case: about 13,900 a day before the fix, hot at 15 s and listed every minute); (c) (b) and a 20-day race open beside it; (d) the days that held
 *          a pot hot for its whole price grace, 11,904 to 11,908 calls a day each (the fix round, red team H1): a pot whose measure cannot be recorded, a
 *          Pyth race with no touch on a keeper with no service key, and a DBC curve pot in which no curve graduated (the by-design case, question 68).
 *          These days send nothing: the days that send are day-walk-sends.test.ts and day-walk-pots.test.ts. With the pace off (the cycle every 15 s) the
 *          head batch alone is 5,760 reads: the figures are given for both.
 * Version: 0.2.0 (the fix round: asserted figures, the walk's kit, the hot days; 0.1.0)
 * Sprint:  53 (lane qs). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Address } from "@solana/kit";
import { Status } from "@brot/sdk/read";

import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { FEEDS, onGrid } from "../../../tests/brot/questions-cake-kit";
import { installLive, raceAsk } from "../../../tests/brot/questions-new-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { addressBytes, ask, E8, openPot, PotFormat, potWorld, readPot, ZERO } from "../../../tests/brot/questions-pot-kit";
import { setFixture } from "../../../tests/brot/readers";
import { expectOk, fundedWallet, now, send, setTime } from "../../../tests/brot/setup";
import { noteSends, PASS_SENDS_PER_DAY } from "../src/guess-budget";
import { contextOf, DAY, guessPot, inLanes, say, stateOf, walk, world, type K } from "./kit/day-kit";
import { potKeeperOn } from "./kit/pot-keeper";
import { hermesByHex } from "./kit/race-fixture";

const D0 = 1_900_000_000n;
const GUESSES: [bigint, bigint][] = [[140n, 1n], [150n, 1n], [155n, 1n], [190n, 5n], [100n, 5n]];

/** A guess pot, five guesses, a hostile first claim of US$40 by another wallet, driven to its second pass with today's bound spent. */
async function hostilePotAtItsBound(w: Parameters<typeof guessPot>[0], k: K, unreadable: Set<string>) {
  const people = await Promise.all(GUESSES.map(() => fundedWallet(w, 1_000n)));
  const a = ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, E8] });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  unreadable.add(at.pot); // the keeper's claim cannot be read (the claim 0 goes after an hour): a pass that carried a RIGHT claim is never bounded, so it is the claim-less pot the bound is for
  for (const [i, p] of people.entries())
    expectOk(await joinPot(w, p, at, 0, GUESSES[i]![1] * 1_000_000_000n, { guess: GUESSES[i]![0] * E8 }));
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  await k.cycle(); // the measure
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)])); // anyone may resolve first, with a wrong radius
  setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
  noteSends(k.deps.memory, at.pot, (readPot(w, at.pot).review_ends_at as bigint) + 1n, PASS_SENDS_PER_DAY);
  const review = readPot(w, at.pot).review_ends_at as bigint;
  for (let i = 0; i < 12; i++) {
    setTime(w.client, review + 1n + BigInt(Math.min(i, 3)) * 3_600n); // the unreadable claim goes as the claim 0 after an hour of failed reads (cake-resolve.ts)
    await k.cycle();
    w.client.svm.expireBlockhash();
  }
  expect(stateOf(w, at.pot)).toMatchObject({ status: Status.InReview, state: 1 }); // a later pass is running: counted, held by the day's bound
  expect(stateOf(w, at.pot).pass).toBeGreaterThanOrEqual(2);
  return at;
}

describe("a whole day through runCycle, every RPC call counted against the plan's 13,600", () => {
  test("(a) pot formats on and no pot: the head batch and the hourly discovery", async () => {
    const { w, k } = await world();
    const ctx = contextOf(k);
    const on = await walk(w, k, ctx, D0);
    say("no pot, pace on", on);
    expect([on.total, on.by.getMultipleAccounts, on.sends]).toEqual([2_461, 2_161, 0]); // 86,400 / 40 s heads, the directory's re-list, the discoveries
    expect(on.lanes).toEqual(inLanes({ F: 2_461 })); // Sprint 54: every call of an idle day is the floor's (lane F)
    const off = await walk(w, k, ctx, D0 + DAY, { idleMs: 15_000 });
    say("no pot, pace off", off);
    expect([off.total, off.by.getMultipleAccounts]).toEqual([6_072, 5_760]);
    expect(off.lanes).toEqual(inLanes({ F: 6_072 }));
  }, 300_000);

  test("(b) one guess pot after a hostile first claim, waiting at its daily bound: quiet until midnight, nothing listed, nothing sent", async () => {
    const { w, k, unreadable } = await world();
    const at = await hostilePotAtItsBound(w, k, unreadable);
    const midnight = ((now(w.client) as bigint) / DAY + 1n) * DAY + 1n;
    noteSends(k.deps.memory, at.pot, midnight, PASS_SENDS_PER_DAY); // the day's bound is spent again the whole of that day
    const ctx = contextOf(k);
    const on = await walk(w, k, ctx, midnight);
    say("hostile pot at its bound, pace on", on);
    expect([on.total, on.sends, on.hot]).toEqual([2_672, 0, 0]); // the idle day (2,461) and the pots' batch every 10 minutes
    expect(on.lanes).toEqual(inLanes({ F: 2_672 }));
    // The old pace, emulated: the runner gives the cycle no report and no word of what waits (what `cycle.ts` did before Sprint 53).
    const old = { ...ctx, cake: { ...ctx.cake!, last: () => null, waiting: () => null, calm: () => false } } as typeof ctx;
    noteSends(k.deps.memory, at.pot, midnight + DAY, PASS_SENDS_PER_DAY);
    const before = await walk(w, k, old, midnight + DAY);
    say("the same pot with the OLD pace (no report, no waiting), pace on", before);
    expect(before.lanes).toEqual(inLanes({ F: 11_904 }));
    expect(before.total).toBe(11_904); // hot at 15 s for the day: 5,760 head reads and 5,760 pot reads (counted at ee47c0f8, Sprint 54 step 0)
    noteSends(k.deps.memory, at.pot, midnight + 2n * DAY, PASS_SENDS_PER_DAY);
    const off = await walk(w, k, ctx, midnight + 2n * DAY, { idleMs: 15_000 });
    say("hostile pot at its bound (the next day), pace OFF (the head batch alone is 5,760)", off);
    expect(off.total).toBe(6_288);
    expect(off.lanes).toEqual(inLanes({ F: 6_288 }));
  }, 600_000);

  test("(c) the worst mix with nothing sent: the pot at its bound and a 20-day race open beside it", async () => {
    const { w, k, unreadable } = await world();
    const at = await hostilePotAtItsBound(w, k, unreadable);
    const start = ((now(w.client) as bigint) / DAY + 1n) * DAY + 1n;
    setTime(w.client, start);
    noteSends(k.deps.memory, at.pot, start, PASS_SENDS_PER_DAY);
    const feeds = ["BTC", "SOL"] as const;
    const live = await installLive(w, [...feeds]);
    const race = await openPot(w, raceAsk(onGrid(start + 20n * DAY), { feeds, targets: [100_000n * E8, 140n * E8] }), "paid", { extra: live });
    expectOk(race.sent);
    const service = hermesByHex((hex) => (hex === FEEDS.BTC.id ? 85_000n * E8 : 120n * E8)); // below both targets: no touch
    k.deps.price = { hermes: service.client } as never;
    const ctx = contextOf(k);
    const mix = await walk(w, k, ctx, start);
    say("pot at its bound + open 20-day race, pace on", mix);
    expect([mix.total, mix.sends, mix.hot]).toEqual([3_608, 0, 0]); // the open race is polled, never hot (it was hot for its whole life)
    expect(mix.lanes).toEqual(inLanes({ F: 3_608 }));
    noteSends(k.deps.memory, at.pot, start + DAY, PASS_SENDS_PER_DAY);
    const off = await walk(w, k, ctx, start + DAY, { idleMs: 15_000 });
    say("pot at its bound + open 20-day race, pace OFF", off);
    expect(off.total).toBe(7_584);
    expect(off.lanes).toEqual(inLanes({ F: 7_584 }));
  }, 900_000);
});

describe("(d) a due record that cannot be made no longer holds the pot hot for the whole price grace (red team H1: 11,904 to 11,908 calls a day each)", () => {
  test("a guess pot whose measure cannot be recorded (the price service fails every try): about 50 tries a day and the idle day", async () => {
    const { w, k } = await world();
    const at = await guessPot(w, 3, 100_000n);
    const deadline = readPot(w, at.pot).deadline_at as bigint;
    k.deps.postProofs = async () => {
      throw new Error("the price service answered 503");
    };
    const day = await walk(w, k, contextOf(k), deadline + 6n);
    say("(d1) one guess pot, its measure failing", day);
    expect(stateOf(w, at.pot).status).toBe(Status.Open); // the grace is 24 hours: still open
    const tries = k.deps.memory.tries(`price:${at.cake}:0:1`);
    expect([tries >= 40, tries <= 60]).toEqual([true, true]); // 1 minute doubling to 30: about 50 a day
    expect(day.hot).toBeLessThan(100); // it was hot for all 5,760 cycles
    expect(day.total).toBe(2_751); // counted at ee47c0f8 (Sprint 54 step 0); it was 11,908
    expect(day.lanes).toEqual(inLanes({ F: 2_751 }));
  }, 900_000);

  test("a keyless keeper and a Pyth race with no touch, the day after its deadline: the liveness record cannot be tried, the pot waits for its window's end", async () => {
    const { w, k } = await world({ key: false });
    const feeds = ["BTC", "SOL"] as const;
    const live = await installLive(w, [...feeds]);
    const deadline = onGrid(now(w.client) + 7n * DAY);
    const race = await openPot(w, raceAsk(deadline, { feeds, targets: [100_000n * E8, 140n * E8] }), "paid", { extra: live });
    expectOk(race.sent);
    const day = await walk(w, k, contextOf(k), deadline + 6n);
    say("(d2) keyless, the race the day after its deadline", day);
    expect(day.hot).toBeLessThan(100); // it was hot for all 5,760 cycles
    expect(day.total).toBe(3_618); // counted at ee47c0f8 (Sprint 54 step 0); it was 11,904
    expect(day.lanes).toEqual(inLanes({ F: 3_612, W: 6 })); // the one liveness record's send is a resolution's: lane W
  }, 900_000);

  test("a DBC curve pot in which no curve graduated (question 68, by design): the stamps are refused and tried about 50 times a day, not hot", async () => {
    const w = await potWorld();
    const k = await potKeeperOn(w, { key: false });
    const clock = () => Number(now(w.client)) * 1_000;
    (k.deps as { nowMs?: () => number }).nowMs = clock;
    (k.deps.pot as { nowMs?: () => number }).nowMs = clock;
    const list = (await Promise.all(Array.from({ length: 5 }, async () => (await generateKeyPairSigner()).address))).sort((a, b) =>
      Buffer.compare(addressBytes(a), addressBytes(b)),
    );
    for (const at of list) setFixture(w.client, "dbc-pool-stage0", { at, mutate: () => {} }); // five curves, none graduated
    const operator = (await generateKeyPairSigner()).address as Address;
    const question = ask(w, { curves: list, usdc: false, operators: [operator, ZERO] });
    const at = await openPot(w, question, "house", { extra: question.curves });
    expectOk(at.sent);
    const deadline = readPot(w, at.pot).deadline_at as bigint;
    const day = await walk(w, k as never, contextOf(k as never), deadline + 6n);
    say("(d3) a curve pot, no curve graduated", day);
    const tries = k.deps.memory.tries(`stamprec:${at.cake}:0`);
    expect([tries >= 40, tries <= 60, stateOf(w, at.pot).status]).toEqual([true, true, Status.Open]); // the grace (24 h) is still running
    expect(day.hot).toBeLessThan(100);
    expect(day.total).toBe(4_204); // counted at ee47c0f8 (Sprint 54 step 0); it was 11,520 plus the listings
    expect(day.lanes).toEqual(inLanes({ F: 3_684, D: 520 })); // the 260 refused stamp records: a record is a duty with a date (lane D), each a blockhash and a simulation
  }, 900_000);
});
