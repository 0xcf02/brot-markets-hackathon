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
 *          (The guess alerts, the pass listing and the daily bound of this round are in guess-fixround-bound.test.ts: split in Sprint 53's fix round, under 200 lines.)
 * Version: 0.2.0 (split)
 * Sprint:  52 (lane qs: the fix round); 53
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, SubjectSource } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { CLAIM_ALERT_TRIES, CLAIM_WAIT_MS, resolve } from "../src/cake-resolve";
import { claimKey, claimsHeld, guessClaim, noteUnread, pruneClaims, readGuessEntries, type ClaimReader } from "../src/guess-radius";

const POT = "SysvarC1ock11111111111111111111111111111111";
const CAKE = "SysvarRent111111111111111111111111111111111";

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
    const cake = (measure: bigint) => ({ format: Format.Guess, state: CakeState.Open, subjects: [{ source: SubjectSource.PythPrice }], records: [{ measure }], infoAt: 0n, content: { opensAt: 100n } }) as never;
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
