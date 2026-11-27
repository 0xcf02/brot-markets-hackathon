/**
 * Purpose: stage 1's search of a race on the same second lock as the book (QUESTION-FORMATS-SPEC 1.0.5 sections 6.8 and 7.8;
 *          Sprint 52 fix round, differential L3 and red team L2), through the binary in LiteSVM: a subject's measure bit over an
 *          `event_at` of zero is no touch, so a search proof that is that subject's true earlier touch is FOUND (the question goes
 *          to stage 2) instead of reverting with `TouchNotEarlier`. The Cake is patched into the state the program never writes,
 *          and the page that re-proves the bare bit is given a crafted account (a previous aggregate before time 0): the one way
 *          the search's `search_held_minute` can be reached. Needs the SBF build. Filter: `bun test tests/ -t "race held minute"`.
 * Version: 0.1.0
 * Sprint:  52 (fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeResolveIx, postPrice, proofsAt } from "./questions-cake-flow";
import { patchCake, readCake } from "./questions-cake-read";
import { aliveAll, clockAt, openRace } from "./questions-new-kit";
import { joinPot, potContestIx, potRereadIx } from "./questions-pot-flow";
import { E8, FIXTURE, readPot } from "./questions-pot-kit";
import { expectOk, fundedWallet, send } from "./setup";

describe("race held minute", () => {
  test("stage 1's search: a bare measure bit over a zero event_at is no held touch: the subject's true earlier touch is found and the question goes to stage 2", async () => {
    const r = await openRace();
    const { w, at, opens, deadline } = r;
    const baker = await fundedWallet(w, 1_000n);
    expectOk(await joinPot(w, baker, at, 1, 2n * P.SOL, { live: r.live }));
    // The state the delta red team asked about: BTC's measure bit over no minute (the program writes no such bit).
    patchCake(w, at.cake, { recorded: 0b10 });
    clockAt(w, deadline + 10n);
    await aliveAll(w, at);
    clockAt(w, deadline + 3_600n);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    expect([readCake(w, at.cake).state, readCake(w, at.cake).winners]).toEqual([1, 0b100]);
    expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
    // The page re-proves the recorded bit at its minute 0: only an account whose previous aggregate is before 0 is the "first
    // update at or after 0", at the record's own value (0) and exponent. Then the search proof: BTC at its target, before the deadline.
    const bare = await postPrice(w, FIXTURE.BTC, { price: 0n, publishTime: 30n, prev: -1n });
    const [found] = await proofsAt(w, opens + 600n, [[FIXTURE.BTC, 100_001n * E8]]);
    expectOk(await send(w, [await potRereadIx(at, [bare, found!])]));
    const pot = readPot(w, at.pot);
    expect([pot.contest_state, pot.stage_one_result]).toEqual([2, 2]);
  });
});
