/**
 * Purpose: the fix round's guess alerts, the pass listing and the daily bound (Sprint 52, lane qs; red team H1, M1, M2, L7, decisions 1 and 8; the rates of Sprint 53's
 *          fix round), on fakes, the second half of guess-fixround.test.ts: `extra_pass` is said for a confirmed pot too, once a pot a day, carrying the pass;
 *          `bound_reached` only after the last allowed pass has completed and failed; the entries of a pass are listed once a run and patched by what landed; the
 *          passes from the second on send at most a bounded number of transactions a day and say so once a day, with the figures at the keeper's rates.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round); 53
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, VoidReason } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { boundReached, watchGuess } from "../src/guess-alerts";
import { bounded, boundFigures, noteSends, PASS_SENDS_PER_DAY, sendsLeft } from "../src/guess-budget";
import { afterLanded, GUESS_FAILED, GUESS_RUNNING, isPassStage } from "../src/guess-plan";
import type { PotAt, PotEntryAt } from "../src/pot-chain";

const POT = "SysvarC1ock11111111111111111111111111111111";
const CAKE = "SysvarRent111111111111111111111111111111111";
const FINAL = 1_000_000n;
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 1n, epoch: 0n }) as never;

const grid = ([min, max, step]: bigint[]) => ({ guessMin: min!, guessMax: max!, guessStep: step! });

function potOf(o: { state?: number; pass?: number; entries?: number; targets?: bigint[]; status?: Status } = {}): PotAt {
  return {
    address: POT,
    cakeAt: CAKE,
    cake: { format: Format.Guess, state: CakeState.Resolved, content: grid(o.targets ?? [10_000n, 20_000n, 100n]) },
    pot: {
      ...{ status: o.status ?? Status.InReview, voidReason: VoidReason.None, finalAt: FINAL, entriesCloseAt: 1n, reviewEndsAt: FINAL },
      ...{ contestState: 0, contestStageEndsAt: 0n, contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, feeCollected: 0 },
      ...{ prizeSettled: 0, creatorShareSettled: 0, shareReserved: 0, prizesSettled: 0 },
      ...{ entryCount: o.entries ?? 3, joinCount: (o.entries ?? 3) * 2, joinsTallied: 0, resolvedAt: FINAL - 43_200n },
      ...{ guessState: o.state ?? GUESS_RUNNING, guess: { pass: o.pass ?? 1, entriesPassed: 0 } },
    },
  } as unknown as PotAt;
}

describe("the guess alerts", () => {
  const run = (at: PotAt, now: bigint, memory = createCakeMemory(), out: Record<string, unknown>[] = []) => {
    const alerter = { alert: (_k: string, _key: string, d: Record<string, unknown>) => (out.push(d), true) };
    watchGuess({ memory, alerter } as never, { pots: [at], chain: chainAt(now) } as never);
    return out;
  };

  test("`bound_reached` only after the last allowed pass has completed and failed", () => {
    // 2 points: bound 1. Pass 2 is the last one allowed.
    expect([boundReached(1, GUESS_FAILED, 1), boundReached(2, GUESS_RUNNING, 1), boundReached(2, GUESS_FAILED, 1), boundReached(3, GUESS_RUNNING, 1)]).toEqual([
      false,
      false,
      true,
      true,
    ]);
    const tiny = potOf({ targets: [10_000n, 10_100n, 100n], pass: 2, state: GUESS_RUNNING });
    expect(run(tiny, FINAL + 10n).map((d) => d.stage)).toEqual(["extra_pass"]); // the last allowed pass running: no alarm
    expect(run(potOf({ targets: [10_000n, 10_100n, 100n], pass: 2, state: GUESS_FAILED }), FINAL + 10n).map((d) => d.stage)).toEqual([
      "extra_pass",
      "bound_reached",
    ]);
    // question 79's grid (101 points) with no measure to count its distances from: the points are the bound, 6 passes after the first (7 in all, the pair pass:
    // it was ceil(log2 101) = 7 after the claimed one). Pass 7 running is still allowed, pass 7 failed is the bound.
    expect(run(potOf({ pass: 7, state: GUESS_RUNNING }), FINAL + 10n).map((d) => d.stage)).toEqual(["extra_pass"]);
    expect(run(potOf({ pass: 7, state: GUESS_FAILED }), FINAL + 10n).map((d) => d.stage)).toEqual(["extra_pass", "bound_reached"]);
    // read on a grid point the 101 points are 51 distances: 5 after the first, 6 in all
    const read = (pass: number, state: number) => {
      const at = potOf({ pass, state });
      (at.cake as unknown as { records: unknown[] }).records = [{ measure: 15_000n }];
      return run(at, FINAL + 10n).map((d) => d.stage);
    };
    expect([read(6, GUESS_RUNNING), read(6, GUESS_FAILED)]).toEqual([["extra_pass"], ["extra_pass", "bound_reached"]]);
  });

  test("a recount that finishes inside one run is heard of: `extra_pass` for a confirmed pot at pass 2 or later", () => {
    const said = run(potOf({ pass: 2, state: 3 }), FINAL + 10n);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ stage: "extra_pass", pass: 2, state: 3 });
    expect(run(potOf({ pass: 1, state: 3 }), FINAL + 10n)).toEqual([]); // the keeper's own right claim: nothing
  });

  test("one hostile claim is one alert a pot a day, never one a pass, and the next day says it again with its pass", () => {
    const memory = createCakeMemory();
    const out: Record<string, unknown>[] = [];
    for (let pass = 2; pass <= 8; pass++) run(potOf({ pass }), FINAL + BigInt(pass) * 600n, memory, out);
    expect(out.filter((d) => d.stage === "extra_pass").map((d) => d.pass)).toEqual([2]); // the first, with its pass
    run(potOf({ pass: 8 }), FINAL + 86_400n + 10n, memory, out);
    expect(out.filter((d) => d.stage === "extra_pass").map((d) => d.pass)).toEqual([2, 8]);
  });
});

describe("the entries of a pass are listed once a run", () => {
  const entry = (n: number, joinsTallied: number, pass: number): PotEntryAt =>
    ({ address: `e${n}`, lamports: 0n, entry: { baker: `b${n}`, answer: 0, joinCount: 2, joinsTallied, pass } }) as unknown as PotEntryAt;
  const tally = (n: number, from: number, to: number, recount = false) =>
    ({ kind: "tally", pot: POT, baker: `b${n}`, answer: 0, from, to, ...(recount ? { recount: true } : {}) }) as never;

  test("what landed patches the listing: a page moves the entry's joins tallied, a zero-join tally sets its pass", () => {
    const list = [entry(1, 0, 0), entry(2, 2, 1), entry(3, 2, 1)];
    const next = afterLanded(list, [tally(1, 0, 2), tally(2, 0, 0, true)], 2);
    expect(next.map((e) => [e.entry.joinsTallied, e.entry.pass])).toEqual([
      [2, 2], // the page reached the entry's two joins: the program counted it into the pass in the same call (Sprint 53's fix round)
      [2, 2],
      [2, 1], // nothing landed for it: untouched
    ]);
    expect(list[1]!.entry.pass).toBe(1); // the listing itself is not mutated
  });

  test("only a guess pot in review is in the pass stage", () => {
    expect(isPassStage(potOf())).toBe(true);
    expect(isPassStage(potOf({ status: Status.Settling }))).toBe(false);
  });
});

const boundFiguresDaysLeftWhenNotFinal = () => boundFigures(potOf({ pass: 2, entries: 200, targets: [0n, 1_048_575n, 1n] }), FINAL, 10, null).days_left;

describe("the later passes are bounded a day", () => {
  test("the first pass is never bounded; from the second on, 200 transactions a day, counted by the pot and the chain's day", () => {
    const memory = createCakeMemory();
    expect([bounded(potOf({ pass: 1 })), bounded(potOf({ pass: 2 }))]).toEqual([false, true]);
    expect(sendsLeft(memory, POT, FINAL)).toBe(PASS_SENDS_PER_DAY);
    noteSends(memory, POT, FINAL, 150);
    noteSends(memory, POT, FINAL + 100n, 50);
    expect(sendsLeft(memory, POT, FINAL + 200n)).toBe(0);
    expect(sendsLeft(memory, "other", FINAL)).toBe(PASS_SENDS_PER_DAY); // another pot's count
    expect(sendsLeft(memory, POT, FINAL + 86_400n)).toBe(PASS_SENDS_PER_DAY); // the next day
  });

  test("the alert's figures: the worst case of 20 passes over 200 entries fits the backstop, 20,000 entries do not", () => {
    const wide = (entries: number) => {
      const at = potOf({ pass: 2, entries, targets: [0n, 1_048_575n, 1n] }); // 2^20 points: 20 passes after the claimed one
      return boundFigures(at, FINAL + 3_600n, 10, FINAL); // 30 days after the final moment, an hour on
    };
    const small = wide(200);
    expect(small).toMatchObject({ entries: 200, passes_left: 20, worst_sends_left: 20 * 26, per_day: PASS_SENDS_PER_DAY, fits: "yes" });
    expect(small.days_left).toBe(29); // 30 days after the FINAL moment, an hour on
    expect(boundFiguresDaysLeftWhenNotFinal()).toBe(0); // no final moment, no backstop to count to
    expect(small.days_needed).toBe(3); // 520 sends at 200 a day (26 a pass: 3 transactions a round of 24, a last round of 8 and the recount): inside the 30 of the backstop
    const big = wide(20_000);
    expect(big).toMatchObject({ entries: 20_000, worst_sends_left: 20 * 2_501, fits: "no" }); // 50,020 sends: 251 days at the bound
  });
});
