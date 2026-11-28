/**
 * Purpose: the fix round's guess duties (Sprint 52, lane qs; red team H1, M1, M2, L1, L4, L7, differential D-2, D-5, D-6, D-7, coordinator
 *          H1, M1; decisions 1, 3, 4 and 8), on fakes: the claim's read is HELD to the pot's own counts and read at `confirmed` (a truncated
 *          or empty answer, or a join that does not decode, is a failed read, never a claim and never cached); the claim is keyed by the pot
 *          AND its opening, pruned once the Cake is no longer open, dropped when the resolution lands; a second opening of the same question never
 *          sends the first's radius (a guess's question key hashes its deadline, which is past once the pot has been opened and closed, so the
 *          same address cannot open again with a different opening: the test keys by `opens_at` all the same, as the defence it is); the claim
 *          0 goes out only after an hour of failed reads, on a counter of its own that never spends the resolution's tries; `extra_pass` is
 *          said for a confirmed pot too, once a pot a day, carrying the pass; `bound_reached` only after the last allowed pass has completed
 *          and failed; the entries of a pass are listed once a run and patched by what landed; the passes from the second on send at most
 *          a bounded number of transactions a day and say so once a day.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, VoidReason } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { CLAIM_ALERT_TRIES, CLAIM_WAIT_MS, resolve } from "../src/cake-resolve";
import { boundReached, watchGuess } from "../src/guess-alerts";
import { bounded, boundFigures, noteSends, PASS_SENDS_PER_DAY, sendsLeft } from "../src/guess-budget";
import { afterLanded, GUESS_FAILED, GUESS_RUNNING, isPassStage } from "../src/guess-plan";
import { claimKey, claimsHeld, guessClaim, noteUnread, pruneClaims, readGuessEntries, type ClaimReader } from "../src/guess-radius";
import type { PotAt, PotEntryAt } from "../src/pot-chain";

const POT = "SysvarC1ock11111111111111111111111111111111";
const CAKE = "SysvarRent111111111111111111111111111111111";
const FINAL = 1_000_000n;
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 1n, epoch: 0n }) as never;

describe("the claim's read is held to the pot's own counts", () => {
  const calls: Record<string, unknown>[] = [];
  const rpcOf = (answers: unknown[][]) => ({
    getProgramAccounts: (_program: unknown, options: Record<string, unknown>) => {
      calls.push(options);
      return { send: async () => answers.shift() ?? [] };
    },
  });

  test("an answer that holds fewer entries than the pot states is a failed read", async () => {
    calls.length = 0;
    await expect(readGuessEntries(rpcOf([[]]) as never, POT as never, { entryCount: 2 })).rejects.toThrow(/partial read: 0 of 2 entries/);
    // an empty pot that states an empty pot reads fine
    expect(await readGuessEntries(rpcOf([[]]) as never, POT as never, { entryCount: 0 })).toEqual([]);
  });

  test("the read goes out at `confirmed`, like the pot's own (the node's default is finalized, a minute behind), and it is ONE listing: no join is read", async () => {
    calls.length = 0;
    await readGuessEntries(rpcOf([[]]) as never, POT as never, { entryCount: 0 });
    expect(calls.map((c) => c.commitment)).toEqual(["confirmed"]);
  });

  test("an entry that does not decode is not listed, so the pot's own count catches it: a failed read, never skipped", async () => {
    const garbage = { pubkey: CAKE, account: { owner: POT, lamports: 1n, data: ["AAAA", "base64"] } };
    await expect(readGuessEntries(rpcOf([[garbage]]) as never, POT as never, { entryCount: 1 })).rejects.toThrow(/partial read: 0 of 1 entries/);
  });
});

describe("the claim cache", () => {
  const cake = (open = CakeState.Open) => ({ format: Format.Guess, state: open, records: [{ measure: 150n }], infoAt: 0n, content: { opensAt: 100n } }) as never;
  const facts = (guess: bigint): ClaimReader => async () => ({
    countMin: 10n,
    entries: [{ guess, amount: 10n }],
  });

  test("a claim is read once; the same pot at another opening is read again and never takes the first's radius", async () => {
    const memory = createCakeMemory();
    let reads = 0;
    const read: ClaimReader = async (rpc, at) => {
      reads++;
      return facts(reads === 1 ? 190n : 155n)(rpc, at);
    };
    const first = await guessClaim(memory, {} as never, { address: POT as never, cake: cake(), opensAt: 100n }, read);
    expect(first).toBe(40n);
    expect(await guessClaim(memory, {} as never, { address: POT as never, cake: cake(), opensAt: 100n }, read)).toBe(40n);
    expect(reads).toBe(1);
    // Same address, another opening (a pot opened again): its own claim, read fresh.
    const second = await guessClaim(memory, {} as never, { address: POT as never, cake: cake(), opensAt: 200n }, read);
    expect([second, reads]).toEqual([5n, 2]);
    expect(claimsHeld(memory).sort()).toEqual([claimKey(POT, 100n), claimKey(POT, 200n)].sort());
  });

  test("a failed read caches nothing", async () => {
    const memory = createCakeMemory();
    const bad: ClaimReader = async () => {
      throw new Error("a partial read");
    };
    await expect(guessClaim(memory, {} as never, { address: POT as never, cake: cake(), opensAt: 100n }, bad)).rejects.toThrow();
    expect(claimsHeld(memory)).toEqual([]);
  });

  test("a claim is pruned once its Cake is no longer open (a resolved or closed pot keeps none)", async () => {
    const memory = createCakeMemory();
    await guessClaim(memory, {} as never, { address: POT as never, cake: cake(), opensAt: 100n }, facts(155n));
    const pots = (state: CakeState) => [{ address: POT, cake: cake(state) }];
    pruneClaims(memory, pots(CakeState.Open));
    expect(claimsHeld(memory)).toEqual([claimKey(POT, 100n)]);
    pruneClaims(memory, pots(CakeState.Resolved));
    expect(claimsHeld(memory)).toEqual([]);
    await guessClaim(memory, {} as never, { address: POT as never, cake: cake(), opensAt: 100n }, facts(155n));
    pruneClaims(memory, []); // the pot is gone from the view
    expect(claimsHeld(memory)).toEqual([]);
  });
});

describe("a measure at or below zero (lane qp's fix round: the program voids StaleFeed and takes no claim)", () => {
  test("the keeper reads nothing and claims 0, never a negative radius; a price still reads the pot", async () => {
    const memory = createCakeMemory();
    let reads = 0;
    const read: ClaimReader = async () => {
      reads++;
      return { countMin: 10n, entries: [{ guess: 10n, amount: 10n }] };
    };
    const cake = (measure: bigint) => ({ format: Format.Guess, state: CakeState.Open, records: [{ measure }], infoAt: 0n, content: { opensAt: 100n } }) as never;
    for (const measure of [0n, -1n, -(10n ** 30n)])
      expect(await guessClaim(memory, {} as never, { address: POT as never, cake: cake(measure), opensAt: 100n }, read)).toBe(0n);
    expect([reads, claimsHeld(memory)]).toEqual([0, []]); // nothing read, nothing remembered
    expect(await guessClaim(memory, {} as never, { address: POT as never, cake: cake(15n), opensAt: 100n }, read)).toBe(5n);
    expect(reads).toBe(1);
  });
});

describe("the claim 0 waits an hour, on a counter of its own", () => {
  test("three failed reads alert `claim_unread`, none sends claim 0, and the resolution's tries are untouched until an hour has passed", async () => {
    const memory = createCakeMemory();
    const [alerts, logs]: [string[], string[]] = [[], []];
    const deps = { memory, alerter: null, price: null, log: (e: string) => void logs.push(e) };
    const rpc = { getMultipleAccounts: () => ({ send: async () => Promise.reject(new Error("the method is not available")) }) };
    const landing = { rpc, payer: { address: POT }, dryRun: true, fees: {}, batchMax: 1 };
    const cake = { format: Format.Guess, records: [{ measure: 150n }], infoAt: 0n, content: { opensAt: 100n } };
    const report = { cakes: 0, recorded: 0, resolved: 0, poolsUpdated: 0, failed: 0 };
    const seen = new Set<string>(); // the cycle's own de-duplication (cake-duty.ts `alert`): one alert a key
    const alert = (k: string, key: string, d: Record<string, unknown>) => {
      if (!seen.has(`${k}:${key}`)) alerts.push(String(d.stage));
      seen.add(`${k}:${key}`);
    };
    const go = (nowMs: number) =>
      resolve(deps as never, landing as never, { campaign: POT, cakeAt: CAKE, pot: true, cake } as never, { nowMs, report, alert: alert as never }).catch(
        () => undefined, // no cluster behind the landing: only what happens before it is the proof
      );
    // The claim's back-off is 1, 2, 4, 8, 16, 30 minutes: tries at 0, 1, 3, 7, 15, 31, 61 minutes.
    for (const minute of [0, 1, 3]) await go(minute * 60_000);
    expect(logs.filter((e) => e === "guess-claim")).toHaveLength(CLAIM_ALERT_TRIES);
    expect(alerts).toEqual(["claim_unread"]);
    for (const minute of [7, 15, 31]) await go(minute * 60_000); // the old rule sent claim 0 at the fourth try, 7 minutes in
    expect(alerts).toEqual(["claim_unread"]);
    expect(memory.tries(`resolve:${CAKE}`)).toBe(0); // the resolution's own counter was never spent
    expect(CLAIM_WAIT_MS).toBe(3_600_000);
    await go(61 * 60_000); // an hour of failed reads: now the resolution goes with the claim 0 and says so
    expect(alerts).toEqual(["claim_unread", "claim_zero"]);
  });

  test("a read that works clears the failures in a row", async () => {
    const memory = createCakeMemory();
    noteUnread(memory, claimKey(POT, 100n), 0);
    expect(noteUnread(memory, claimKey(POT, 100n), 60_000)).toMatchObject({ count: 2, forMs: 60_000 });
    const read: ClaimReader = async () => ({ countMin: 10n, entries: [] });
    const cake = { format: Format.Guess, records: [{ measure: 1n }], infoAt: 0n } as never;
    await guessClaim(memory, {} as never, { address: POT as never, cake, opensAt: 100n }, read);
    expect(noteUnread(memory, claimKey(POT, 100n), 120_000)).toMatchObject({ count: 1, forMs: 0 });
  });
});

function potOf(o: { state?: number; pass?: number; entries?: number; targets?: bigint[]; status?: Status } = {}): PotAt {
  return {
    address: POT,
    cakeAt: CAKE,
    cake: { format: Format.Guess, state: CakeState.Resolved, content: { targets: o.targets ?? [10_000n, 20_000n, 100n] } },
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
      [2, 0],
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
    expect(small).toMatchObject({ entries: 200, passes_left: 20, worst_sends_left: 20 * (20 + 1), per_day: PASS_SENDS_PER_DAY, fits: "yes" });
    expect(small.days_left).toBe(29); // 30 days after the FINAL moment, an hour on
    expect(boundFiguresDaysLeftWhenNotFinal()).toBe(0); // no final moment, no backstop to count to
    expect(small.days_needed).toBe(3); // 420 sends at 200 a day: inside the 7 days of review and the 30 of the backstop
    const big = wide(20_000);
    expect(big).toMatchObject({ entries: 20_000, worst_sends_left: 20 * (2_000 + 1), fits: "no" }); // 40,020 sends: 201 days at the bound
  });
});
