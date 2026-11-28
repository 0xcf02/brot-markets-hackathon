/**
 * Purpose: Sprint 53's keeper fixes, on fakes (lane qs), the first half (the second is s53-keeper-edges.test.ts): the delta red team's H1 (a pot at its daily
 *          bound or in a back-off is quiet until its own turn), I2 (an open race, F9, pool, curve or counter is polled, never hot for its whole life), M1
 *          (the bound is for counts, a confirmed pot is never bounded), M2 (the bound is a setting, refused outside 20 to 1,000) and L5 (the bound counts
 *          transactions). The fix round's due records in back-off are pot-waiting-records.test.ts; the counted days through `runCycle` are day-walk*.test.ts.
 * Version: 0.2.0 (the fix round: split, the thresholds moved to guess-pass-cost.test.ts; 0.1.0)
 * Sprint:  53 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, SubjectSource } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { paceOf, waitMs } from "../src/pace";
import { atBound, bounded, noteSends, nextDay, PASS_SENDS_PER_DAY, perDayFromEnv, perDayOf, sendsLeft, setPerDay } from "../src/guess-budget";
import { GUESS_CONFIRMED, GUESS_RUNNING } from "../src/guess-plan";
import type { PotAt } from "../src/pot-chain";
import { OPEN_REREAD_MS, potsReadDue, potTurn, QUIET_REREAD_MS } from "../src/pot-pace";
import { transactionsOf } from "../src/pot-round";
import { potWaiting } from "../src/pot-waiting";

const BASE = 1_800_000_000n;
const DEADLINE = BASE + 20n * 86_400n;
const chainAt = (t: bigint, epoch = 1n) => ({ unixTimestamp: t, slot: 9n, epoch }) as never;

type CakeOver = { format?: Format; source?: SubjectSource; epochs?: [bigint, bigint]; recorded?: number };
function cakeOf(o: CakeOver = {}) {
  return {
    state: CakeState.Open,
    format: o.format ?? Format.Guess,
    subjectCount: 1,
    subjects: [{ source: o.source ?? SubjectSource.PythPrice, field: 0, group: 0, direction: 0, account: "11111111111111111111111111111111", feedId: new Uint8Array(32) }],
    recorded: o.recorded ?? 0,
    records: [{ baseline: 0n, measure: 0n, eventAt: 0n, baselineSlot: 0n, measureSlot: 0n, exponent: -8 }],
    content: { opensAt: BASE - 100n, deadlineAt: DEADLINE, epochStart: o.epochs?.[0] ?? 0n, epochEnd: o.epochs?.[1] ?? 0n, targets: [10_000n, 20_000n, 100n], bounds: [], threshold: 0n },
    infoAt: 0n,
    bookClosesAt: o.format === Format.Race ? DEADLINE + 3_600n : 0n,
    priceGraceSecs: 86_400,
    counterGraceSecs: 300,
    reserved: new Uint8Array(107),
  };
}
const openPot = (cake: unknown): PotAt =>
  ({ address: "P", cakeAt: "C", cake, pot: { status: Status.Open, voidReason: 0, finalAt: 0n, entriesCloseAt: BASE, reviewEndsAt: 0n, reviewWindowSecs: 0 } }) as unknown as PotAt;

describe("I2: an open pot of a format whose duties follow no moment is polled, never hot for its life", () => {
  const formats: [string, CakeOver][] = [
    ["a race on prices", { format: Format.Race }],
    ["a race on curves", { format: Format.Race, source: SubjectSource.DbcGraduation }],
    ["F9 on the Clock", { format: Format.When, source: SubjectSource.Clock }],
    ["a stake pool's epoch", { source: SubjectSource.StakePoolYield, epochs: [5n, 6n] }],
    ["a curve's graduation", { source: SubjectSource.DbcGraduation }],
    ["a counter", { source: SubjectSource.HubBurns }],
  ];
  for (const [name, over] of formats)
    test(`${name}: quiet, read again every minute, hot only once something is due`, () => {
      const at = openPot(cakeOf(over));
      expect(potTurn(at, chainAt(BASE))).toMatchObject({ hot: false, work: false, rereadMs: OPEN_REREAD_MS });
      expect(potTurn(at, chainAt(BASE + 15n * 86_400n)).hot).toBe(false); // two weeks into a 20-day life: still not hot
    });

  test("hot when its Cake is decidable or a record is due", () => {
    expect(potTurn(openPot(cakeOf({ format: Format.Race })), chainAt(DEADLINE + 3_601n)).hot).toBe(true); // the book closed
    expect(potTurn(openPot(cakeOf({ source: SubjectSource.DbcGraduation })), chainAt(DEADLINE + 5n)).hot).toBe(true); // the stamp is due
    expect(potTurn(openPot(cakeOf({ source: SubjectSource.StakePoolYield, epochs: [1n, 2n] })), chainAt(BASE, 1n)).hot).toBe(true); // its epoch
    expect(potTurn(openPot(cakeOf({ source: SubjectSource.HubBurns })), chainAt(DEADLINE + 31n * 86_400n)).hot).toBe(true); // the 30-day limit
  });

  test("the cached list of an open race is read again after a minute, a quiet pot's after ten", () => {
    const [race, guess] = [openPot(cakeOf({ format: Format.Race })), openPot(cakeOf())];
    const at = (nowMs: number, pots: PotAt[]) => potsReadDue({ pots, atMs: 0 }, { nowMs, discoverAtMs: Infinity, chain: chainAt(BASE) });
    expect([at(30_000, [race]), at(OPEN_REREAD_MS, [race])]).toEqual([false, true]);
    expect([at(OPEN_REREAD_MS, [guess]), at(QUIET_REREAD_MS, [guess])]).toEqual([false, true]);
    expect(at(OPEN_REREAD_MS, [guess, race])).toBe(true); // one polled pot sets the cadence of the batch
  });

  test("a day of the real rules: head batch every 40 s, the pots' batch every minute: 3,600 of the day's 13,600", () => {
    const race = openPot(cakeOf({ format: Format.Race }));
    const quiet = { counts: { resolved: 0, wouldResolve: 0, notYet: 0, refused: 0, failed: 0 }, settle: { enabled: true, pending: { tally: 0 }, landed: 0, wouldSend: 0, refused: 0, failed: 0 }, contest: null, pool: { landed: 0, failed: 0 } };
    let [nowMs, calls, cache]: [number, number, { pots: PotAt[]; atMs: number } | null] = [0, 0, null];
    while (nowMs < 86_400_000) {
      const chain = chainAt(BASE + BigInt(Math.floor(nowMs / 1_000)));
      calls++;
      if (potsReadDue(cache, { nowMs, discoverAtMs: Infinity, chain })) [calls, cache] = [calls + 1, { pots: [race], atMs: nowMs }];
      nowMs += waitMs(paceOf({ chain, campaigns: [], pots: [race] } as never, quiet as never), 15_000, 40_000);
    }
    expect(calls).toBeLessThanOrEqual(2_160 + 1_440 + 2);
    expect(calls).toBeLessThan(11_520 / 3); // hot for life it was 11,520
  });
});

const FINAL = 1_000_000n;
const POT = "SysvarC1ock11111111111111111111111111111111";
const CAKE = "SysvarRent111111111111111111111111111111111";
function guessPot(o: { state?: number; pass?: number; entries?: number } = {}): PotAt {
  return {
    address: POT,
    cakeAt: CAKE,
    cake: { format: Format.Guess, state: CakeState.Resolved, content: { guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n } },
    pot: {
      ...{ status: Status.InReview, voidReason: 0, finalAt: FINAL, entriesCloseAt: 1n, reviewEndsAt: FINAL },
      ...{ contestState: 0, contestStageEndsAt: 0n, contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, feeCollected: 0 },
      ...{ prizeSettled: 0, creatorShareSettled: 0, shareReserved: 0, prizesSettled: 0 },
      ...{ entryCount: o.entries ?? 3, joinCount: 6, joinsTallied: 0, resolvedAt: FINAL - 43_200n },
      ...{ guessState: o.state ?? GUESS_RUNNING, guess: { pass: o.pass ?? 2, entriesPassed: 0 } },
    },
  } as unknown as PotAt;
}

describe("H1: a pot waiting at its bound or in a back-off is quiet until its own turn", () => {
  const price = {} as never;
  test("a guess pot that spent today's bound waits for the next UTC midnight; the backstop's day and a confirmed pot never wait", () => {
    const memory = createCakeMemory();
    const waiting = potWaiting({ memory, price } as never, () => 0);
    const [at, now] = [guessPot(), FINAL + 10n];
    expect(waiting(at, chainAt(now))).toBeNull();
    noteSends(memory, POT, now, PASS_SENDS_PER_DAY);
    expect(waiting(at, chainAt(now))).toBe(nextDay(now));
    expect(waiting(guessPot({ state: GUESS_CONFIRMED }), chainAt(now))).toBeNull(); // M1: confirmed is never bounded
    expect(waiting(guessPot({ pass: 1 }), chainAt(now))).toBeNull(); // the first pass is never bounded
    const limit = FINAL + 2_592_000n;
    noteSends(memory, POT, limit, PASS_SENDS_PER_DAY);
    expect(waiting(at, chainAt(limit))).toBeNull(); // at the backstop the refund's finalize is never held
  });

  test("an open pot whose resolution is in its back-off waits for the back-off's end; with no key a due price record waits for its window's end", () => {
    const memory = createCakeMemory();
    const at = openPot(cakeOf());
    const late = chainAt(DEADLINE + 31n * 86_400n); // past the 30-day limit: decidable
    memory.failed("resolve:C", 1_000); // one minute of back-off
    expect(potWaiting({ memory, price } as never, () => 1_000)(at, late)).toBe(DEADLINE + 31n * 86_400n + 60n);
    expect(potWaiting({ memory, price } as never, () => 62_000)(at, late)).toBeNull(); // over
    const keyless = potWaiting({ memory: createCakeMemory(), price: null } as never, () => 0);
    const due = chainAt(DEADLINE + 5n); // the measure is due and cannot be tried
    expect(keyless(at, due)).toBe(DEADLINE + 86_400n + 1n);
    expect(potWaiting({ memory: createCakeMemory(), price } as never, () => 0)(at, due)).toBeNull(); // with a key it is work
  });

  test("the pace: at its bound the pot is not hot and its turn is the midnight; the last report of the runner is read", () => {
    const memory = createCakeMemory();
    const at = guessPot();
    const t = FINAL + 10n;
    noteSends(memory, POT, t, PASS_SENDS_PER_DAY);
    const waiting = potWaiting({ memory, price } as never, () => 0);
    const quiet = { counts: { resolved: 0, wouldResolve: 0, notYet: 0, refused: 0, failed: 0 }, settle: { enabled: true, pending: { tally: 0 }, landed: 0, wouldSend: 0, refused: 0, failed: 0 }, contest: null, pool: { landed: 0, failed: 0 } };
    const view = { chain: chainAt(t), campaigns: [], pots: [at] } as never;
    expect(paceOf(view, quiet as never).hot).toBe("pot"); // before: no report of the runner, work: hot
    const pace = paceOf(view, quiet as never, waiting);
    expect([pace.hot, pace.dueInSecs]).toEqual([null, Number(nextDay(t) - t)]);
    expect(waitMs(pace, 15_000, 40_000)).toBe(40_000);
    expect(potsReadDue({ pots: [at], atMs: 0 }, { nowMs: 120_000, discoverAtMs: Infinity, chain: chainAt(t), waiting })).toBe(false);
  });
});

describe("M1 and M2: the bound is for counts, and a setting", () => {
  test("a confirmed pot is not bounded; the first pass is not", () => {
    expect([bounded(guessPot({ pass: 2 })), bounded(guessPot({ pass: 2, state: GUESS_CONFIRMED })), bounded(guessPot({ pass: 1 }))]).toEqual([true, false, false]);
    const memory = createCakeMemory();
    noteSends(memory, POT, FINAL + 10n, PASS_SENDS_PER_DAY);
    expect(atBound(memory, guessPot(), chainAt(FINAL + 10n))).toBe(true);
    expect(atBound(memory, guessPot({ state: GUESS_CONFIRMED }), chainAt(FINAL + 10n))).toBe(false);
  });

  test("KEEPER_GUESS_PASS_SENDS_PER_DAY: 200 by default, 20 to 1,000, refused outside; the holder's setting is what a pot may send", () => {
    expect(perDayFromEnv({})).toBe(200);
    expect(perDayFromEnv({ KEEPER_GUESS_PASS_SENDS_PER_DAY: "  " })).toBe(200);
    expect([perDayFromEnv({ KEEPER_GUESS_PASS_SENDS_PER_DAY: "20" }), perDayFromEnv({ KEEPER_GUESS_PASS_SENDS_PER_DAY: "1000" })]).toEqual([20, 1_000]);
    for (const bad of ["19", "1001", "2.5", "many", "-5"])
      expect(() => perDayFromEnv({ KEEPER_GUESS_PASS_SENDS_PER_DAY: bad })).toThrow(/is refused/);
    const memory = createCakeMemory();
    expect(perDayOf(memory)).toBe(200);
    setPerDay(memory, 400);
    expect(sendsLeft(memory, POT, FINAL)).toBe(400);
    noteSends(memory, POT, FINAL, 399);
    expect(sendsLeft(memory, POT, FINAL)).toBe(1);
  });

  test("L5: the bound counts the transactions that landed: each signature once, a chunk of two is two", () => {
    const r = (signature?: string, outcome = "landed") => ({ key: "k", kind: "tally", outcome, detail: null, ...(signature ? { signature } : {}) }) as never;
    expect(transactionsOf([r("a"), r("a"), r("a"), r("b")])).toBe(2);
    expect(transactionsOf([r(undefined, "refused"), r(undefined, "refused")])).toBe(0); // nothing sent, nothing counted
    expect(transactionsOf([r(undefined, "wouldSend"), r(undefined, "wouldSend")])).toBe(1); // a dry run's chunk is one
  });
});
