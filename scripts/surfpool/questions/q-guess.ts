/**
 * Purpose: question 79 on the surfnet, in SOL and USDC (F7, the typed guess, QUESTION-FORMATS-SPEC 6.7): "guess SOL's close on a
 *          date". A pot on a grid of US$50 to US$150 in steps of US$1 opens by a wallet, six wallets place their guesses (US$95,
 *          98, 100, 100, 103 and 120 with 3, 1, 2, 2, 1 and 5 units), the measure of US$99.50 is recorded at the deadline, the
 *          resolution claims the radius US$0.50 (the sort of rule CN says it is the band), the first pass confirms it, and the
 *          pot is reviewed, snapshotted, paid and closed with every wallet counted. The hostile first claim and the backstop
 *          are Part B's. The LiteSVM reference is tests/brot/questions-guess.test.ts.
 * Version: 0.1.1 (Sprint 58, lane qw: tracked price feeds are per world; 0.1.0)
 * Sprint:  56 (lane qp, Part A); 58
 */
import { Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk } from "../../validator/rpc";
import { joinPot, newBaker, openPot, resolvePot, unitOf } from "./pot-flow";
import { E8, feedOf, track } from "./prices";
import { finish, potStart, recordAll, weekAhead } from "./q-pot";
import type { Scenario } from "./scenarios";
import { advance, nowOf, type QWorld } from "./world";

export const MEASURED = 99n * E8 + E8 / 2n;
export const CROWD: [bigint, bigint][] = [
  [95n, 3n],
  [98n, 1n],
  [100n, 2n],
  [100n, 2n],
  [103n, 1n],
  [120n, 5n],
];
export const RIGHT = E8 / 2n;

/** The pot of question 79 opened, the crowd placed, the measure recorded; returns what `resolve` needs. */
export async function guessToMeasure(w: QWorld, usdc: boolean, topUp = false) {
  const cx = await potStart(w, usdc, [Format.Guess]);
  track(w, "SOL");
  const ask: PotAsk = {
    format: Format.Guess,
    answerCount: 0,
    subjects: [{ source: SubjectSource.PythPrice, feedIndex: feedOf("SOL").index }],
    deadlineAt: await weekAhead(w),
    values: [50n * E8, 150n * E8, E8],
  };
  const p = await openPot(cx, ask, "question 79");
  const unit = unitOf(cx);
  const bakers = [];
  for (const [g, u] of CROWD) {
    const baker = await newBaker(cx, p);
    expectOk(await joinPot(cx, baker, p, 0, u * unit, { guess: g * E8 }), `guess ${g}`);
    // A top-up joins the same guess again: the entry then has two joins to read.
    if (topUp && g !== 120n) expectOk(await joinPot(cx, baker, p, 0, unit, { guess: g * E8 }), `top-up ${g}`);
    bakers.push(baker);
  }
  await advance(w, ask.deadlineAt + 30n - (await nowOf(w)));
  const proofs = await recordAll(cx, p, "measure", ["SOL"], [MEASURED]);
  return { cx, p, bakers, proofs };
}

async function q79(w: QWorld, usdc: boolean) {
  const { cx, p, proofs } = await guessToMeasure(w, usdc);
  await resolvePot(cx, p, RIGHT);
  return finish(cx, p, 0b1, usdc ? "window" : { contest: proofs }, { guess: { measured: MEASURED, radius: RIGHT } });
}

export const guessRuns: Record<string, Scenario> = { "79": q79 };
