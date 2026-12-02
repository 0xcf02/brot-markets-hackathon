/**
 * Purpose: the guess on a counter whose growth passes an `i64` (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 54, carried: "when a guess
 *          opens on a source that is not a price (question 81) the measured value can pass an i64 and the 128-bit page returns"). A grid's
 *          largest point fits an `i64` (every GUESS is a 64-bit one) but a DAMM v2 pool's LP counter is a `u128`, so a growth of 2^70
 *          is a measured value no price can be: every distance is then `Distance::Wide`, the path `math/pot_guess_place.rs` says is
 *          reachable ONLY here. The pot is tallied, finalized, settled and closed to the last unit on the sort's radius (a right claim, a
 *          wrong one), and the counting page that takes the verdict is measured beside the same crowd on a 64-bit measure (2^62: the SAME branch,
 *          so the difference is the 128-bit compares alone): a figure, not a line (the counting page's line, 150% of today's tally, is Ronaldo's). Needs the SBF build. Filter: `bun test tests/ -t "counter guess, wide"`.
 * Version: 0.1.0
 * Sprint:  54 (the pots' carried items)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { readCake } from "./questions-cake-read";
import { CROWD, opened, resolved } from "./questions-counters-guess-kit";
import { entriesOfGuess, place, sortedRadius, toSnapshot } from "./questions-guess-kit";
import { potConfirmIx } from "./questions-pot-flow";
import { readPot } from "./questions-pot-kit";
import { gone, potTallyIx, settleAll } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send } from "./setup";

const WIDE = 2n ** 70n; // 1,180,591,620,717,411,303,424: past an i64 (9.2e18) and past a u64 (1.8e19)
const NARROW = 2n ** 62n; // fits an i64: the same crowd, claim and branch as the wide run, `Distance::Narrow`
const RUNS = 12;
const WIDE_COST = 29; // measured like for like by the differential review (3,827 on 2^62, 3,856 on 2^64 and 2^70)

/** The crowd places its guesses, the measure is `growth` over the baseline, the pot resolves with `claim`. */
async function crowd(growth: bigint, claim: bigint | null) {
  const r = await opened(false);
  const unit = P.SOL;
  const bakers = [];
  for (const [g, u] of CROWD) {
    const b = await fundedWallet(r.w, 1_000n);
    expectOk(await place(r.w, b, r.at, g, u * unit));
    bakers.push(b);
  }
  const right = sortedRadius(
    CROWD.map(([g]) => ({ guess: g })),
    growth,
  )!;
  expectOk(await resolved(r, growth, claim ?? right));
  const entries = await entriesOfGuess(
    r.w,
    r.at,
    bakers.map((b) => b.address),
  );
  return { ...r, bakers, entries, right };
}

describe("counter guess, wide", () => {
  for (const claimWrong of [false, true]) {
    test(`a growth of 2^70 (${claimWrong ? "a wrong claim" : "the right claim"}): the radius is the sort's, the pot closes to the unit`, async () => {
      const c = await crowd(WIDE, claimWrong ? 7n : null);
      expect(readCake(c.w, c.at.cake).measured).toBe(WIDE);
      await toSnapshot(c.w, c.at, c.entries);
      const pot = readPot(c.w, c.at.pot);
      expect([pot.guess_state, pot.guess.radius_confirmed]).toEqual([3, c.right]);
      await settleAll(
        c.w,
        c.at,
        c.bakers.map((b) => b.address),
        { payer: pot.payer, finalized: true },
      );
      expect(gone(c.w, c.at.pot)).toBe(true);
    });
  }

  test(`the counting page that takes the verdict, wide and narrow: the least and the greatest of ${RUNS} runs (a figure, no line)`, async () => {
    const figures: Record<string, number[]> = { wide: [], narrow: [] };
    for (let i = 0; i < RUNS; i++) {
      for (const [name, growth] of [
        ["wide", WIDE],
        ["narrow", NARROW],
      ] as const) {
        const c = await crowd(growth, null);
        expectOk(await send(c.w, [await potConfirmIx(c.w.team, c.at.pot)]));
        for (const e of c.entries.slice(1)) expectOk(await send(c.w, [await potTallyIx(c.at, e.entry, e.baker, 0, 1)]));
        const last = c.entries[0]!;
        const sent = expectOk(await send(c.w, [await potTallyIx(c.at, last.entry, last.baker, 0, 1)]));
        figures[name]!.push(Number(sent.computeUnits));
      }
    }
    for (const [name, v] of Object.entries(figures))
      console.log(
        `counter guess, counting page, ${name} measure: least ${Math.min(...v)}, greatest ${Math.max(...v)} of ${v.length}`,
      );
    // Like for like (the same crowd, claim and branch): the 128-bit comparisons cost `WIDE_COST` CU on the counting page.
    expect(Math.min(...figures.wide!) - Math.min(...figures.narrow!)).toBe(WIDE_COST);
    expect(Math.max(...figures.wide!)).toBe(Math.min(...figures.wide!));
  }, 600_000);
});
