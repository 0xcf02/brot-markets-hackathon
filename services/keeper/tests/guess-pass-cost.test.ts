/**
 * Purpose: what a later pass of a guess pot costs, COUNTED through the pot duties and not re-derived (Sprint 53's fix round, red team M2, coordinator
 *          M1, differential L6): the runbook's first formula (`ceil(N / 10) + 1` transactions a pass) was written from the arithmetic and a test that
 *          recomputed it, so it could not fail when its premise was wrong: a round is 24 steps cut into chunks of 10 (10, 10 and 4: three transactions
 *          in SOL) and a USDC chunk lands 6 steps a transaction (five for the round), 25% and 108% over it. Here a pass of N tallies is run through
 *          `potDuties` on a fake chain that lands everything, in SOL and in USDC, and the transactions the bound booked are compared with `passSends`;
 *          then the thresholds the runbook and `keeper.env.example` print are the `maxEntries` of that counted rate, a 2,700-entry pot on the widest
 *          grid is told it does NOT fit, and the days of the worst-case table are rounded up. The ride of `pot_finalize` is never alone in a transaction.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { CakeState, Currency, Format, Status } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { boundFigures, maxEntries, passSends, PASS_SENDS_PER_DAY, sendsLeft } from "../src/guess-budget";
import { GUESS_RUNNING } from "../src/guess-plan";
import { chunksFromEnd } from "../src/pot-chunks";
import { potDuties } from "../src/pot-duty";
import { createUsdcState } from "../src/usdc-state";
import { CHAIN, fakeChain, key, pot as fakePot } from "./kit/pot-fake";

/** A pot of `entries` entries in the second pass, RUNNING: the plan is `entries` zero-join tallies. */
async function run(entries: number, usdc: boolean) {
  const base = fakePot(7, { status: Status.InReview, finalAt: 0n, currency: usdc ? Currency.Usdc : Currency.Sol });
  // (the entries beyond a round's 24 are planned in the next round of the same run; the fake chain's pot never moves, so a run is one round)
  const at = {
    ...base,
    cake: { format: Format.Guess, state: CakeState.Resolved, records: [{ measure: 15_000n }], content: { opensAt: 1n, guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n } },
    pot: { ...base.pot, ...{ entryCount: entries, joinCount: entries, joinsTallied: entries, guessState: GUESS_RUNNING, guess: { pass: 2, entriesPassed: 0 } } },
  } as never as typeof base;
  const bakers = Array.from({ length: entries }, (_, i) => key(100 + i));
  const chain = await fakeChain({ entries: new Map([[at.address, bakers]]), usable: bakers });
  const memory = createCakeMemory();
  const deps = { memory, usdc: createUsdcState(), nowMs: () => 1_000_000, log: () => {}, alerter: null };
  const report = await potDuties(deps as never, chain.landing, { pots: [at], chain: CHAIN } as never);
  return { booked: PASS_SENDS_PER_DAY - sendsLeft(memory, at.address, CHAIN.unixTimestamp), report, chain };
}

describe("a later pass's transactions, counted through the pot duties", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: the transactions booked for a pass of N tallies are \`passSends\` less its recount`, async () => {
      // One round of the pass per run (the fake chain's pot does not move): a round of 24 is the rate, and a last round of fewer carries the ride of
      // `pot_finalize` in its last transaction (the sizes chosen are those where the ride adds no transaction of its own: see the chunks' test below).
      for (const n of usdc ? [7, 12, 15, 24, 25, 100] : [1, 9, 11, 15, 19, 24, 25, 100]) {
        const { booked } = await run(n, usdc);
        expect([n, booked]).toEqual([n, passSends(Math.min(n, 24), 10, usdc) - 1]); // the recount is the pass's one more; a round is 24 steps
      }
    }, 120_000);
  }

  test("the rates the runbook states: a round of 24 is 3 transactions in SOL and 5 in USDC; a pass of 150 is 19 and 31 (the red team's 19, counted on the binary)", () => {
    expect([passSends(24, 10, false), passSends(24, 10, true)]).toEqual([4, 6]); // the recount beside the round
    expect([passSends(150, 10, false) - 1, passSends(150, 10, true) - 1]).toEqual([19, 31]);
    expect(passSends(150, 10, false)).toBe(20); // the runbook's old formula said 16: ceil(150 / 10) + 1
  });

  test("the ride of `pot_finalize` is never alone in a transaction: a last round of exactly 10 or 20 counts still carries it in its last transaction", () => {
    expect(chunksFromEnd([...Array(20).keys(), "finalize"], 10).map((c) => c.length)).toEqual([1, 10, 10]);
    expect(chunksFromEnd([...Array(20).keys(), "finalize"], 10).at(-1)!.at(-1)).toBe("finalize");
    expect(chunksFromEnd([...Array(10).keys(), "finalize"], 10).at(-1)).toContain("finalize");
    expect(chunksFromEnd([1, 2, 3, "finalize"], 10)).toEqual([[1, 2, 3, "finalize"]]);
  });
});

describe("the thresholds the runbook prints are the counted rate's", () => {
  const grids: [string, number][] = [["2^20 points", 20], ["10,001 points", 13], ["101 points", 6], ["with the claim", 1]];
  test("the most entries a grid finishes inside 30 days at 200, 400 and 1,000 a day, SOL and USDC (the reviews' 2,396 / 3,682 / 7,992 and 1,436 / 2,208 / 4,796)", () => {
    const most = (usdc: boolean, perDay: number) => grids.map(([, p]) => maxEntries(p, perDay, 30, 10, usdc));
    expect(most(false, 200)).toEqual([2_396, 3_682, 7_992, 47_996]);
    expect(most(true, 200)).toEqual([1_436, 2_208, 4_796, 28_796]);
    expect(most(false, 400)).toEqual([4_796, 7_378, 15_994, 95_996]);
    expect(most(false, 1_000)).toEqual([11_996, 18_452, 39_994, 239_996]);
    const runbook = readFileSync(new URL("../../../deploy/vps/runbooks/guess-pass.md", import.meta.url), "utf8");
    const env = readFileSync(new URL("../../../deploy/vps/v5-staging/env/keeper.env.example", import.meta.url), "utf8");
    for (const n of ["2,396", "3,682", "7,992", "1,436", "2,208", "4,796", "47,996", "11,996", "18,452", "39,994"]) expect(runbook).toContain(n);
    for (const n of ["2,396", "7,992"]) expect(env).toContain(n);
    for (const stale of ["2,990", "9,990", "1,794", "4,600", "59,990"]) expect(runbook + env).not.toContain(stale);
  });

  test("the alert's figures: a pot of 2,700 entries on the widest grid is told it does NOT fit (it was told it did, and refunded); a 2,000-entry pot does", () => {
    const wide = (entries: number, currency = Currency.Sol) =>
      ({
        address: key(1),
        cake: { format: Format.Guess, content: { guessMin: 10n, guessMax: 10n + 1_048_575n, guessStep: 1n }, records: [{ measure: 1n }] }, // read below the grid: every point is its own distance
        pot: { guess: { pass: 2 }, entryCount: entries, currency },
      }) as never;
    const FINAL = 1_800_000_000n;
    const big = boundFigures(wide(2_700), FINAL + 3_600n, 10, FINAL);
    expect([big.worst_sends_left, big.days_needed, big.fits]).toEqual([20 * 339, 34, "no"]); // 20 passes of 339 transactions: the keeper's 6,780
    expect(boundFigures(wide(2_000), FINAL + 3_600n, 10, FINAL).fits).toBe("yes");
    expect(boundFigures(wide(2_000, Currency.Usdc), FINAL + 3_600n, 10, FINAL).fits).toBe("no"); // a USDC pass costs more: 1,436 entries is the most
  });

  test("the worst cases of the runbook, in transactions and days rounded UP (it counted 60 and 200 for 60.03 and 200.1)", () => {
    const days = (entries: number, passes: number) => Math.ceil((passes * passSends(entries, 10, false)) / 200);
    expect([days(200, 6), days(200, 20), days(20_000, 6), days(20_000, 20)]).toEqual([1, 3, 76, 251]);
    expect([passSends(200, 10, false), passSends(20_000, 10, false)]).toEqual([26, 2_501]);
  });
});
