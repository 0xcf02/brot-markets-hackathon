/**
 * Purpose: Sprint 53's keeper fixes, on fakes, the second half (lane qs; the first is s53-keeper.test.ts, split so each file stays under 200 lines): the ride
 *          of `pot_finalize` on the last count, L1 (a failed pots' read forgets no claim), L2 (the claim's reads carry the cycle's slot, at every call site
 *          that makes one: the resolution's, the recount's), L3 (the env example's cap), L4 (no Pyth key: the grace's marks) and H1 (the wait of a pot that
 *          moves nothing doubles).
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { noKeyMarks } from "../src/cake-nokey";
import { GUESS_CONFIRMED, GUESS_RUNNING, rideFinalize } from "../src/guess-plan";
import { claimKey, claimsHeld, guessClaim, pruneClaims, readGuessEntries, type ClaimReader } from "../src/guess-radius";
import type { PotAt } from "../src/pot-chain";
import { potDuties } from "../src/pot-duty";
import { waitKey } from "../src/pot-state";
import { createUsdcState } from "../src/usdc-state";
import { fakeChain, key, pot as fakePot, CHAIN } from "./kit/pot-fake";

const DEADLINE = 1_800_000_000n + 20n * 86_400n;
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

describe("the ride of pot_finalize on the last count", () => {
  const tally = (n: number) => ({ kind: "tally", pot: POT, baker: `b${n}`, answer: 0, from: 0, to: 2 }) as never;
  test("only when every step left is a count of this round and the pass is running", () => {
    const steps = [tally(1), tally(2)];
    expect(rideFinalize(guessPot({ pass: 1 }), steps, steps)).toMatchObject({ kind: "finalize", ride: true });
    expect(rideFinalize(guessPot({ pass: 1 }), [...steps, tally(3)], steps)).toBeNull(); // counts remain after this round
    expect(rideFinalize(guessPot({ pass: 1 }), [{ kind: "guessRecount", pot: POT } as never], [{ kind: "guessRecount", pot: POT } as never])).toBeNull();
    expect(rideFinalize(guessPot({ pass: 1, state: GUESS_CONFIRMED }), steps, steps)).toBeNull(); // nothing to wait for
    expect(rideFinalize(guessPot({ pass: 1 }), [], [])).toBeNull();
  });
});

describe("L1, L2, L3 and L4", () => {
  const cake = { format: Format.Guess, records: [{ measure: 1n }], infoAt: 0n, content: { opensAt: 100n } } as never;
  test("L1: a cycle whose pots' read failed forgets no claim; an empty list of pots forgets them", async () => {
    const memory = createCakeMemory();
    const read: ClaimReader = async () => ({ countMin: 10n, entries: [] });
    await guessClaim(memory, {} as never, { address: POT as never, cake, opensAt: 100n }, read);
    expect(claimsHeld(memory)).toEqual([claimKey(POT, 100n)]);
    pruneClaims(memory, undefined);
    pruneClaims(memory, null);
    expect(claimsHeld(memory)).toEqual([claimKey(POT, 100n)]);
    pruneClaims(memory, []);
    expect(claimsHeld(memory)).toEqual([]);
  });

  test("L2: the claim's reads carry the cycle's slot as `minContextSlot`", async () => {
    const options: Record<string, unknown>[] = [];
    const rpc = { getProgramAccounts: (_p: unknown, o: Record<string, unknown>) => (options.push(o), { send: async () => [] }) };
    await readGuessEntries(rpc as never, POT as never, { entryCount: 0 }, 77n);
    expect(options.map((o) => o.minContextSlot)).toEqual([77n]); // the one listing of the entries
    options.length = 0;
    await readGuessEntries(rpc as never, POT as never, { entryCount: 0 });
    expect(options.map((o) => "minContextSlot" in o)).toEqual([false]); // no slot given: none asked (a test's, a first run's)
    let seen: bigint | null | undefined;
    const reader: ClaimReader = async (_rpc, _pot, slot) => ((seen = slot), { countMin: 10n, entries: [] });
    await guessClaim(createCakeMemory(), {} as never, { address: POT as never, cake, opensAt: 100n, minSlot: 88n }, reader);
    expect(seen).toBe(88n);
  });

  test("L3: the env example says the cap is 5 to 600 and names the new setting", () => {
    const text = readFileSync(new URL("../../../deploy/vps/v5-staging/env/keeper.env.example", import.meta.url), "utf8");
    expect(text).toContain("number from 5 to 600; below 5 the keeper refuses to start");
    expect(text).not.toContain("from 1 to 600");
    expect(text).toContain("KEEPER_GUESS_PASS_SENDS_PER_DAY=200");
  });

  test("L4: with no key a due record says the grace's marks (early now, ending in the last eighth), once, naming the cause", () => {
    const said: [string, string, Record<string, unknown>][] = [];
    const memory = createCakeMemory();
    const task = {
      cakeAt: "C",
      campaign: "P",
      cake: { priceGraceSecs: 86_400 },
      alert: (kind: string, k: string, d: Record<string, unknown>) => memory.firstAlert(`${kind}:${k}`) && said.push([kind, k, d]),
    } as never;
    const due = [{ subject: 0, what: 1, lastAt: DEADLINE + 86_400n, window: "due", source: 0 }] as never;
    noKeyMarks(task, due, DEADLINE + 10n);
    noKeyMarks(task, due, DEADLINE + 20n);
    expect(said.map(([kind, k, d]) => [kind, k, d.stage, d.why])).toEqual([["cake_grace_ending", "C:0:1:early", "early", "no Pyth service key"]]);
    noKeyMarks(task, due, DEADLINE + 86_400n - 10_000n); // the last eighth of the grace is 10,800 s
    expect(said.map(([, , d]) => d.stage)).toEqual(["early", "ending"]);
  });
});

describe("H1: a pot that keeps moving nothing waits 1 minute, 2, 4, 8 and 16 (the tries were forgotten when a wait ended)", () => {
  test("thirty minutes of a held payout: a handful of listings, not one a minute", async () => {
    const at = fakePot(4);
    const baker = key(100);
    const chain = await fakeChain({ entries: new Map([[at.address, [baker]]]) });
    const memory = createCakeMemory();
    const usdc = createUsdcState();
    let ms = 1_000_000;
    const deps = { memory, usdc, nowMs: () => ms, log: () => {}, alerter: null };
    usdc.held.set(`potEntry:${at.address}:${baker}:0`, [baker]);
    for (let i = 0; i < 31 * 6; i++) {
      ms += 10_000;
      await potDuties(deps as never, chain.landing, { pots: [at], chain: CHAIN } as never);
    }
    // The waits end at minutes 1, 3, 7, 15 and 31 of a run every 10 s: each recheck lists once.
    expect(chain.count("getProgramAccounts")).toBeLessThanOrEqual(7);
    expect(memory.tries(waitKey(at.address))).toBeGreaterThanOrEqual(5);
    // An account that changes is news: the tries start again.
    const moved = { ...at, pot: { ...at.pot, seq: at.pot.seq + 1n } };
    ms += 10_000;
    await potDuties(deps as never, chain.landing, { pots: [moved as never], chain: CHAIN } as never);
    expect(memory.tries(waitKey(at.address))).toBe(1);
  });
});
