/**
 * Purpose: the daily bound counts TRANSACTIONS, not chunks (Sprint 53; Sprint 52's delta red team L5, the survivor of part A's mutation run): a USDC pot lands
 *          6 steps a transaction (a token tail makes each step bigger), so a chunk of 10 counts is TWO transactions on the wire, and a round of 24 counts
 *          (chunks of 10, 10 and 4) is five. The bound must say 195 left after it, not 197 (one a chunk) and not 176 (one a step). Run through the pot duties
 *          on a fake chain whose every transaction lands, so the call site that books the sends (pot-round.ts) is the one under test.
 * Version: 0.1.0
 * Sprint:  53 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Currency, Format, Status } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { PASS_SENDS_PER_DAY, sendsLeft } from "../src/guess-budget";
import { GUESS_RUNNING } from "../src/guess-plan";
import { potDuties } from "../src/pot-duty";
import { createUsdcState } from "../src/usdc-state";
import { CHAIN, fakeChain, key, pot as fakePot } from "./kit/pot-fake";

describe("L5: a chunk landed as two transactions is two sends of the bound", () => {
  test("24 recount tallies of a USDC pot in the second pass: chunks of 10, 10 and 4 land as 5 transactions, and the day has 195 left", async () => {
    const base = fakePot(7, { status: Status.InReview, finalAt: 0n, currency: Currency.Usdc });
    const entries = 25; // more than a round's 24: no pot_finalize rides the last count
    const at = {
      ...base,
      cake: { format: Format.Guess, state: CakeState.Resolved, records: [{ measure: 15_000n }], content: { opensAt: 1n, guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n } },
      pot: {
        ...base.pot,
        ...{ entryCount: entries, joinCount: entries, joinsTallied: entries, guessState: GUESS_RUNNING, guess: { pass: 2, entriesPassed: 0 } },
      },
    } as never as typeof base;
    const bakers = Array.from({ length: entries }, (_, i) => key(100 + i));
    const chain = await fakeChain({ entries: new Map([[at.address, bakers]]), usable: bakers });
    const memory = createCakeMemory();
    const deps = { memory, usdc: createUsdcState(), nowMs: () => 1_000_000, log: () => {}, alerter: null };
    expect(sendsLeft(memory, at.address, CHAIN.unixTimestamp)).toBe(PASS_SENDS_PER_DAY);
    const report = await potDuties(deps as never, chain.landing, { pots: [at], chain: CHAIN } as never);
    expect(report.landed).toBe(24); // the round's 24 counts
    expect(chain.count("sendTransaction")).toBe(5); // 6 + 4, 6 + 4 and 4: the wire's count, whatever the chunks
    expect(sendsLeft(memory, at.address, CHAIN.unixTimestamp)).toBe(PASS_SENDS_PER_DAY - 5);
  });
});
