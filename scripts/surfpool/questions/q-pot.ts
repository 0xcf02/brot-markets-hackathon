/**
 * Purpose: questions 63 and 71 on the pot (QUESTION-FORMATS-SPEC 6.4 and 6.5) on the surfnet, in SOL and USDC: 63 "which rises
 *          most this week" (F4, multiple choice, a baseline and a measure per subject) and 71 "where SOL closes on a date" (F5,
 *          ranges on a price level: no baseline, one measure at the deadline, a lower bound in and an upper bound out). A paying
 *          wallet opens, bakers join on every answer (one with Turbo, one wallet on two answers), the records and the
 *          resolution come from the keeper's wallet, the review is the team's confirm (SOL) or the 12-hour window crossed
 *          (USDC), and the pot is tallied, finalized, paid and closed with every wallet counted against the SDK's math.
 *          The LiteSVM references are tests/brot/questions-pot-cycle.test.ts and questions-pot-ranges.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import { FEATURES, Format, Status, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk } from "../../validator/rpc";
import { newCx, type Cx } from "./campaign-flow";
import { E8, feedOf, minuteOf, proofsAt } from "./prices";
import {
  joinPot,
  newBaker,
  openPot,
  readPot,
  readPotCake,
  recordPot,
  resolvePot,
  review,
  unitOf,
  type Ending,
  type PotRef,
} from "./pot-flow";
import type { Expect } from "./expect";
import { payPot } from "./pot-pay";
import type { Scenario } from "./scenarios";
import { advance, check, nowOf, switchOn, type QWorld } from "./world";

const WEEK = 7n * 86_400n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);
const price = (symbol: string) => ({ source: SubjectSource.PythPrice, feedIndex: feedOf(symbol).index });

export async function potStart(w: QWorld, usdc: boolean, formats: Format[], sources = [SubjectSource.PythPrice]) {
  await switchOn(w, "kind 19, the pot's formats and its sources", {
    ...{ features: (usdc ? FEATURES.usdc : 0) | FEATURES.turbo, kinds: [19], formats, publicKinds: [19], sources },
  });
  return newCx(w, usdc);
}

/** The deadline a week from now on the question grid. */
export const weekAhead = async (w: QWorld) => onGrid((await nowOf(w)) + WEEK);

/** The records, the resolution and the review of a pot in `cx`, then its pay-out: shared by every pot run. */
export async function finish(cx: Cx, p: PotRef, winners: number, ending: Ending, extra: Partial<Expect> = {}) {
  const pot = await readPot(cx, p.pot);
  const cake = await readPotCake(cx, p.cake);
  check(
    pot.status === Status.InReview && cake.winners === winners,
    `${p.label}: in review (status ${pot.status}, void ${pot.voidReason}), winners ${winners.toString(2)} expected, ${cake.winners.toString(2)} found`,
  );
  await review(cx, p, ending);
  const paid = await payPot(cx, p, { outcome: "Yes", winners, ...extra });
  return `winners ${winners.toString(2).padStart(2, "0")} (mask); ${paid.parties} wallets paid as owed; ${paid.left} program accounts left`;
}

/** Records every subject's `what` ("baseline" at the opening's minute, "measure" at the deadline) with proofs at `prices`. */
export async function recordAll(cx: Cx, p: PotRef, what: "baseline" | "measure", symbols: string[], prices: bigint[]) {
  const pot = await readPot(cx, p.pot);
  const at = what === "baseline" ? minuteOf(pot.opensAt) : pot.deadlineAt;
  const proofs = await proofsAt(
    cx.w,
    at,
    symbols.map((s, i) => [s, prices[i]!]),
  );
  expectOk(await recordPot(cx, p, what, { proofs }), `${p.label}: the ${what}s`);
  return proofs;
}

/** Question 63: BTC, SOL and ETH over a week; SOL +10% rises most. */
async function q63(w: QWorld, usdc: boolean) {
  const cx = await potStart(w, usdc, [Format.MultipleChoice]);
  const ask: PotAsk = {
    format: Format.MultipleChoice,
    answerCount: 3,
    subjects: [price("BTC"), price("SOL"), price("ETH")],
    deadlineAt: await weekAhead(w),
  };
  const p = await openPot(cx, ask, "question 63");
  const unit = unitOf(cx);
  const [b0, b1, b2] = [await newBaker(cx, p), await newBaker(cx, p), await newBaker(cx, p)];
  expectOk(await joinPot(cx, b0, p, 0, unit), "join BTC");
  expectOk(await joinPot(cx, b1, p, 1, 2n * unit, { turbo: unit }), "join SOL with Turbo");
  expectOk(await joinPot(cx, b2, p, 2, unit), "join ETH");
  expectOk(await joinPot(cx, b0, p, 1, unit), "the first baker on SOL too");
  expectOk(await joinPot(cx, b0, p, 1, unit), "and again on SOL");
  const symbols = ["BTC", "SOL", "ETH"];
  const bases = await recordAll(cx, p, "baseline", symbols, [60_000n * E8, 100n * E8, 3_000n * E8]);
  await advance(w, ask.deadlineAt + 30n - (await nowOf(w)));
  const measures = await recordAll(cx, p, "measure", symbols, [63_000n * E8, 110n * E8, 2_940n * E8]);
  await resolvePot(cx, p);
  // The SOL run is contested and re-proven in the records' order (each baseline, then its measure); the USDC run waits its window.
  const contest = [0, 1, 2].flatMap((i) => [bases[i]!, measures[i]!]);
  return finish(cx, p, 0b010, usdc ? "window" : { contest });
}

/** Question 71: where SOL closes, four ranges (below 60, 60 to 120, 120 to 240, 240 and above); US$100 is in the second. */
async function q71(w: QWorld, usdc: boolean) {
  const cx = await potStart(w, usdc, [Format.Ranges]);
  const bounds = [60n * E8, 120n * E8, 240n * E8];
  const ask: PotAsk = {
    format: Format.Ranges,
    answerCount: 4,
    subjects: [price("SOL")],
    deadlineAt: await weekAhead(w),
    values: bounds,
  };
  const p = await openPot(cx, ask, "question 71");
  const unit = unitOf(cx);
  for (let i = 0; i < 4; i++)
    expectOk(await joinPot(cx, await newBaker(cx, p), p, i, BigInt(i + 1) * unit), `join range ${i}`);
  await advance(w, ask.deadlineAt + 30n - (await nowOf(w)));
  const measure = await recordAll(cx, p, "measure", ["SOL"], [100n * E8]);
  await resolvePot(cx, p);
  return finish(cx, p, 0b0010, usdc ? "window" : { contest: measure });
}

export const potRuns: Record<string, Scenario> = { "63": q63, "71": q71 };
