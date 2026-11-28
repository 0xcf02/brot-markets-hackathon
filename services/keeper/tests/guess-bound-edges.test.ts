/**
 * Purpose: what the bound holds that it has no reason to hold (Sprint 53's fix round, red team L2), on fakes: the pass that carries the keeper's OWN claim is not
 *          bounded (a right claim ends the search at the pass it lands; a pass that failed with it is bounded again), and the last day before the backstop is
 *          never held, by the bound or by the budget: a pot an hour from its limit with five counts left and the day's bound spent still counts.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status, SubjectSource } from "@brot/sdk/read";

import { createCakeMemory } from "../src/cake-memory";
import { bounded, noteSends, PASS_SENDS_PER_DAY, sendsSpent } from "../src/guess-budget";
import { GUESS_FAILED, GUESS_RUNNING } from "../src/guess-plan";
import { guessClaim, type ClaimReader } from "../src/guess-radius";
import { potWaiting } from "../src/pot-waiting";
import type { PotAt } from "../src/pot-chain";


const [POT, CAKE] = ["SysvarC1ock11111111111111111111111111111111", "SysvarRent111111111111111111111111111111111"];
const FINAL = 1_000_000n;
const chainAt = (t: bigint) => ({ unixTimestamp: t, slot: 9n, epoch: 1n }) as never;
const potAt = (o: { state?: number; pass?: number; radius?: bigint; source?: SubjectSource; measure?: bigint } = {}): PotAt =>
  ({
    address: POT,
    cakeAt: CAKE,
    cake: {
      format: Format.Guess,
      state: CakeState.Resolved,
      subjects: [{ source: o.source ?? SubjectSource.PythPrice }],
      records: [{ measure: o.measure ?? 150n }],
      content: { opensAt: 100n, guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n },
    },
    pot: {
      ...{ status: Status.InReview, voidReason: 0, finalAt: FINAL, entriesCloseAt: 1n, reviewEndsAt: FINAL, resolvedAt: FINAL - 43_200n },
      ...{ entryCount: 100, joinCount: 100, joinsTallied: 0, guessState: o.state ?? GUESS_RUNNING, guessRadius: o.radius ?? 0n },
      ...{ guess: { pass: o.pass ?? 2, entriesPassed: 0 } },
      ...{ contestState: 0, contestStageEndsAt: 0n, contestStage2Secs: 0, settleMode: 0, entriesSettled: 0, feeCollected: 0 },
      ...{ prizeSettled: 0, creatorShareSettled: 0, shareReserved: 0, prizesSettled: 0 },
    },
  }) as unknown as PotAt;
const reader = (count: { n: number }): ClaimReader => async () => (count.n++, { countMin: 10n, entries: [155n, 145n, 170n, 120n].map((guess) => ({ guess, amount: 10n })) });

describe("L2: what the bound holds that it has no reason to hold", () => {
  test("the pass that carries the keeper's own claim is not bounded; a pass that failed with it is bounded again", async () => {
    const memory = createCakeMemory();
    const mine = potAt({ radius: 5n });
    expect(bounded(mine, memory)).toBe(true); // no claim held yet (someone else's claim, or nothing)
    await guessClaim(memory, {} as never, { address: POT as never, cake: mine.cake!, opensAt: 100n }, reader({ n: 0 })); // the keeper's claim: 5
    expect(bounded(mine, memory)).toBe(false); // the running pass's radius IS the claim: a right claim ends the search at this pass
    expect(bounded(potAt({ radius: 7n }), memory)).toBe(true); // another radius
    expect(bounded(potAt({ radius: 5n, state: GUESS_FAILED }), memory)).toBe(true); // it failed with the claim
    expect(bounded(mine)).toBe(true); // without the memory the rule is the old one
  });

  test("the last day before the backstop is never held: a pot an hour from its limit with the day's bound spent still counts", () => {
    const memory = createCakeMemory();
    const limit = FINAL + 2_592_000n;
    const at = potAt({ pass: 5 });
    noteSends(memory, POT, limit - 3_600n, PASS_SENDS_PER_DAY);
    expect(sendsSpent(memory, at, chainAt(limit - 3_600n))).toBe(false);
    expect(sendsSpent(memory, at, chainAt(limit - 86_400n))).toBe(false); // the last day begins
    noteSends(memory, POT, limit - 86_401n, PASS_SENDS_PER_DAY);
    expect(sendsSpent(memory, at, chainAt(limit - 86_401n))).toBe(true); // a second earlier it is still bounded
    expect(potWaiting({ memory, price: {} as never }, () => 0)(at, chainAt(limit - 3_600n))).toBeNull();
  });
});

