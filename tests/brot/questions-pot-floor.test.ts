/**
 * Purpose: a pot join's `min_return_bps` is a true floor (QUESTION-FORMATS-SPEC 1.0.5 section 7.1; Sprint 49's fix round,
 *          ORCH 2026-11-25, red team M2 and coordinator M1: "a join's min_return honest"), through the binary in LiteSVM:
 *          a join an hour before the close weighs 500 + floor(9,500 × (E − t) ÷ (E − H)) basis points, and the program
 *          refuses a signed minimum one basis point above `floor(D × wa ÷ (V_before + wa))`, where the full-weight figure
 *          it used to hold it to is many times higher. The oracle is plain BigInt arithmetic written here, apart from
 *          the program's. Needs the SBF build. Filter: `bun test tests/ -t "pot floor"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { joinPot } from "./questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "./questions-pot-kit";
import { expectError, expectOk, fundedWallet, setTime } from "./setup";

const BPS = 10_000n;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

/** P05 in plain arithmetic: full to the knee, then 500 + floor(9,500 × (E − t) ÷ (E − H)). */
function weight(period: bigint, t: bigint): bigint {
  const knee = period / 2n;
  return t <= knee ? BPS : 500n + (9_500n * (period - t)) / (period - knee);
}

describe("pot floor", () => {
  test("a late join's signed minimum is held to its own weighted return, a basis point above it refused", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    // One SOL on answer 0 at full weight, three on answer 1: the red team's shape.
    expectOk(await joinPot(w, await fundedWallet(w), o, 0, P.SOL));
    expectOk(await joinPot(w, await fundedWallet(w), o, 1, 3n * P.SOL));
    const pot = readPot(w, o.pot);
    const [opens, close] = [pot.opens_at as bigint, pot.entries_close_at as bigint];
    const at = close - 3_600n;
    setTime(w.client, at);

    const amount = P.SOL;
    const wgt = weight(close - opens, at - opens);
    const wa = (amount * wgt) / BPS;
    expect(wgt < 1_000n).toBe(true);
    // The books as they stand after the join, and the distributable, in plain arithmetic.
    const sponsors = (pot.sponsors as { amount: bigint }[]).reduce((s, x) => s + x.amount, 0n);
    const prizes = (pot.prize_lamports as bigint) + sponsors + (pot.creator_prize_lamports as bigint);
    const [before, others] = [P.SOL, 3n * P.SOL];
    const [right, wrong] = [before + amount, others];
    const cap = ((right + wrong) * BigInt(pot.fee_cap_bps)) / BPS;
    const fee = min((wrong * BigInt(pot.fee_bps) + BPS - 1n) / BPS, cap);
    const share = ((right + wrong) * BigInt(pot.creator_share_bps)) / BPS;
    const distributable = right + wrong - fee - min(share, wrong - fee) + prizes;
    const floorBps = (((distributable * wa) / (before + wa)) * BPS) / amount;
    const fullBps = (((distributable * amount) / right) * BPS) / amount;
    expect(fullBps > floorBps * 5n).toBe(true);

    const late = await fundedWallet(w);
    expectError(await joinPot(w, late, o, 0, amount, { minReturnBps: Number(floorBps) + 1 }), "ReturnBelowMinimum");
    // What a client that signs the weighted figure it shows is never refused for, the old guard's best case aside.
    expectError(await joinPot(w, late, o, 0, amount, { minReturnBps: Number(fullBps) }), "ReturnBelowMinimum");
    expectOk(await joinPot(w, late, o, 0, amount, { minReturnBps: Number(floorBps) }));
  });

  test("in the first half of the entry period the figure is the full-weight one: the knee is full weight", async () => {
    const w = await potWorld();
    const o = await openPot(w, ask(w));
    expectOk(o.sent);
    expectOk(await joinPot(w, await fundedWallet(w), o, 0, P.SOL));
    expectOk(await joinPot(w, await fundedWallet(w), o, 1, 3n * P.SOL));
    const pot = readPot(w, o.pot);
    setTime(w.client, (pot.opens_at as bigint) + ((pot.entries_close_at as bigint) - (pot.opens_at as bigint)) / 2n);
    const sponsors = (pot.sponsors as { amount: bigint }[]).reduce((s, x) => s + x.amount, 0n);
    const prizes = (pot.prize_lamports as bigint) + sponsors;
    const [right, wrong] = [2n * P.SOL, 3n * P.SOL];
    const fee = min((wrong * BigInt(pot.fee_bps) + BPS - 1n) / BPS, ((right + wrong) * BigInt(pot.fee_cap_bps)) / BPS);
    const share = ((right + wrong) * BigInt(pot.creator_share_bps)) / BPS;
    const distributable = right + wrong - fee - min(share, wrong - fee) + prizes;
    const fullBps = (((distributable * P.SOL) / right) * BPS) / P.SOL;
    const buyer = await fundedWallet(w);
    expectError(await joinPot(w, buyer, o, 0, P.SOL, { minReturnBps: Number(fullBps) + 1 }), "ReturnBelowMinimum");
    expectOk(await joinPot(w, buyer, o, 0, P.SOL, { minReturnBps: Number(fullBps) }));
  });
});
