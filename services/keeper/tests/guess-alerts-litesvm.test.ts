/**
 * Purpose: a guess pot's alerts say their figures from a Cake the BINARY wrote (Sprint 53's fix round, red team M3), on LiteSVM: the keeper read the grid from
 *          `content.targets`, which is zero on a real guess Cake (the fakes of the tests all carried `targets: [10_000n, 20_000n, 100n]`), so `passBound` was 0
 *          on every real pot, `bound_reached` ("a bug, at once") fired on any failed first pass, and `daily_bound` always said one pass left and `fits: yes`. A
 *          pot of 5 guesses on a grid of a million points, resolved first by another wallet with a wrong radius, is read as the cycle reads it and each
 *          alert (`extra_pass`, `daily_bound`, `bound_reached`, `guess_unconfirmed`) is said from it: the grid is 1,000,001 points, the measure 150 gives 500,001
 *          distinct distances, so the program's bound is 18 passes after the first. Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";

import { setTime } from "../../../tests/brot/setup";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { readChainView } from "../src/chain";
import { sayDailyBound, sayExtraPass, watchGuess } from "../src/guess-alerts";
import { GUESS_FAILED, GUESS_RUNNING, gridPoints, passBound } from "../src/guess-plan";
import { readPots } from "../src/pot-chain";
import { createCakeMemory } from "../src/cake-memory";
import { hostilePots, world } from "./kit/day-kit";

describe("the alerts' figures, read from a guess Cake the program wrote", () => {
  test("the grid is guessMin to guessMax by guessStep: 1,000,001 points and 18 passes after the first; every alert says it", async () => {
    const { w, k, unreadable } = await world();
    const [at] = await hostilePots(w, k, unreadable, 1, 5);
    setTime(w.client, BigInt(readPot(w, at!.pot).review_ends_at) + 1n);
    const view = await readChainView(k.chain.rpc, k.payer.address);
    const pots = await readPots(k.chain.rpc, k.scan, view.config, 1_000);
    const real = pots.find((p) => p.address === at!.pot)!;
    expect([gridPoints(real.cake!), passBound(real.cake!)]).toEqual([1_000_001n, 18]);
    expect(real.cake!.content.targets.every((t) => t === 0n)).toBe(true); // what the keeper used to read: zero on a real guess Cake
    const said: { kind: string; key: string; detail: Record<string, unknown> }[] = [];
    const deps = { memory: createCakeMemory(), alerter: { alert: (kind: string, key: string, detail: Record<string, unknown>) => (said.push({ kind, key, detail }), true) } };
    const chain = view.chain;
    const guess = (pass: number, state: number) => ({ ...real, pot: { ...real.pot, guessState: state, guess: { ...real.pot.guess, pass } } });
    // extra_pass and daily_bound on pass 2: 18 passes left, 5 entries a pass of 2 transactions (one tally round of 5 and the recount)
    sayExtraPass(deps as never, guess(2, GUESS_RUNNING), 2, chain.unixTimestamp);
    sayDailyBound(deps as never, guess(2, GUESS_RUNNING), chain, 10);
    // a failed pass 2 of a pot that may take 19: no `bound_reached`; the last allowed pass failed (pass 19): the alert, with the bound
    watchGuess(deps as never, { pots: [guess(2, GUESS_FAILED)], chain });
    expect(said.filter((s) => (s.detail as { stage?: string }).stage === "bound_reached")).toEqual([]);
    watchGuess(deps as never, { pots: [guess(19, GUESS_FAILED)], chain });
    const by = (stage: string) => said.find((s) => s.detail.stage === stage)!.detail;
    expect(by("extra_pass")).toMatchObject({ bound: 18, points: 1_000_001, pass: 2 });
    expect(by("daily_bound")).toMatchObject({ passes_left: 18, entries: 5, worst_sends_left: 18 * 2, fits: "yes" }); // it said one pass left whatever the pot
    expect(by("bound_reached")).toMatchObject({ bound: 18, points: 1_000_001, pass: 19, runbook: "guess-pass" });
    // an unconfirmed radius an hour after the question was final: the same bound beside it
    watchGuess(deps as never, { pots: [real], chain: { ...chain, unixTimestamp: BigInt(real.pot.reviewEndsAt) + 3_700n } });
    expect(by("after_final")).toMatchObject({ bound: 18, points: 1_000_001 });
  }, 300_000);
});
