/**
 * Purpose: a first-pass page that completes an entry counts it (Sprint 53's fix round, red team L1, differential L1): `afterLanded` left `entry.pass` at 0, so the next round of
 *          the same pass planned a zero-join tally for an entry the program had counted, which it refuses (`RecountNotAllowed`): 16 refusals on 200 guesses, a simulation
 *          each, a back-off on the key the next pass's real count uses, and no `pot_finalize` on the last count. Pure; the 200-guess run on LiteSVM asserts 0 refusals
 *          (guess-keeper-200.test.ts).
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { CakeState, Format, Status } from "@brot/sdk/read";

import { afterLanded, GUESS_RUNNING, guessSteps, recountEntries } from "../src/guess-plan";
import type { PotAt } from "../src/pot-chain";


const POT = "SysvarC1ock11111111111111111111111111111111";
const potAt = (o: { pass?: number } = {}): PotAt =>
  ({
    address: POT,
    cakeAt: POT,
    cake: { format: Format.Guess, state: CakeState.Resolved, content: { opensAt: 100n, guessMin: 10_000n, guessMax: 20_000n, guessStep: 100n } },
    pot: { status: Status.InReview, voidReason: 0, entryCount: 3, guessState: GUESS_RUNNING, guess: { pass: o.pass ?? 1, entriesPassed: 0 } },
  }) as unknown as PotAt;

describe("differential L1: the next round of a first pass plans no zero-join tally for an entry a page just counted", () => {
  test("a page that reaches the entry's join count counts it into the pass; a page short of it does not", () => {
    const entry = (b: string, joins: number) => ({ address: b, lamports: 0n, entry: { baker: b, answer: 0, joinCount: joins, joinsTallied: 0, pass: 0 } }) as never;
    const page = (b: string, from: number, to: number) => ({ kind: "tally", pot: POT, baker: b, answer: 0, from, to }) as never;
    const entries = [entry("A", 1), entry("B", 1), entry("C", 2)];
    const cached = afterLanded(entries, [page("A", 0, 1), page("B", 0, 1), page("C", 0, 1)], 1);
    expect(cached.map((e: any) => [e.entry.baker, e.entry.joinsTallied, e.entry.pass])).toEqual([["A", 1, 1], ["B", 1, 1], ["C", 1, 0]]); // C has one join to go
    const at = potAt({ pass: 1 });
    const steps = guessSteps(at, cached, 0n, [page("C", 1, 2)], 0n);
    expect(steps.filter((s: any) => s.kind === "tally" && s.recount)).toEqual([]); // no zero-join tally of A or B: the program counted them
    expect(recountEntries(at, cached)).toEqual([]);
    const later = afterLanded(cached, [page("C", 1, 2)], 1);
    expect((later[2] as any).entry.pass).toBe(1);
  });
});

