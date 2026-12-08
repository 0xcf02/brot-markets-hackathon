/**
 * Purpose: questions 85 and 86 on the race (F8, QUESTION-FORMATS-SPEC 6.8) on the surfnet, in SOL and USDC: 85 "SOL reaches a
 *          price before BTC does" on absolute targets and 86 "which of BTC, SOL and ETH rises 10% first" on percent targets from
 *          baselines (BONK, WIF and FARTCOIN are feeds the devnet build refuses in a Cake, so the run uses the three it
 *          records). Bakers join every answer reading each subject's sponsored account; the first touch (K8's proof of a whole
 *          minute) decides, the book stays open one review window, then `cake_resolve`, the review, the pay-out and the close.
 *          The special runs (a no-touch race with every liveness record, and voided without them) are Part B's.
 *          The LiteSVM references are tests/brot/questions-race.test.ts and questions-race-lifecycle.test.ts.
 * Version: 0.1.1 (Sprint 58, lane qw: tracked price feeds are per world; 0.1.0)
 * Sprint:  56 (lane qp, Part A); 58
 */
import type { Address } from "@solana/kit";

import { Direction, Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk, expectRefusal } from "../../validator/rpc";
import type { Cx } from "./campaign-flow";
import { finish, potStart, weekAhead } from "./q-pot";
import {
  joinPot,
  newBaker,
  openPot,
  readPot,
  readPotCake,
  recordPot,
  resolvePot,
  unitOf,
  type PotRef,
} from "./pot-flow";
import { E8, feedOf, LIVE, minuteOf, proofsAt, sponsoredOf, track } from "./prices";
import type { Scenario } from "./scenarios";
import { advance, check, nowOf, type QWorld } from "./world";

export const subject = (symbol: string, percent: boolean) => ({
  source: SubjectSource.PythPrice,
  feedIndex: feedOf(symbol).index,
  field: percent ? 1 : 0,
  direction: Direction.Above,
});

/** The touch of `subject` at `minute` (the clock 30 s past it), then the book held open until it closes; returns the Cake. */
async function touchAndClose(
  cx: Cx,
  p: PotRef,
  symbols: string[],
  who: number,
  price: bigint,
  joiner: () => Promise<void>,
) {
  const { w } = cx;
  const pot = await readPot(cx, p.pot);
  const minute = minuteOf(pot.opensAt) + 1_200n;
  await advance(w, minute + 30n - (await nowOf(w)));
  const proofs = await proofsAt(w, minute, [[symbols[who]!, price]]);
  expectOk(await recordPot(cx, p, "touch", { subjects: [who], proofs, at: minute }), `${p.label}: the touch`);
  const cake = await readPotCake(cx, p.cake);
  check(cake.infoAt === minute, `${p.label}: the book remembers the touch's minute`);
  await joiner();
  await advance(w, cake.bookClosesAt - (await nowOf(w)));
  return { cake, proof: proofs[0]! };
}

async function run(w: QWorld, usdc: boolean, label: string, symbols: string[], percent: boolean, targets: bigint[]) {
  const cx = await potStart(w, usdc, [Format.Race]);
  for (const s of symbols) track(w, s);
  const ask: PotAsk = {
    format: Format.Race,
    answerCount: symbols.length + 1,
    subjects: symbols.map((s) => subject(s, percent)),
    deadlineAt: await weekAhead(w),
    values: targets,
  };
  const p = await openPot(cx, ask, label);
  const live = await Promise.all(symbols.map(sponsoredOf));
  const bases: Address[] = [];
  if (percent) {
    const opens = minuteOf((await readPot(cx, p.pot)).opensAt);
    const proofs = await proofsAt(
      w,
      opens,
      symbols.map((s) => [s, LIVE[s]!]),
    );
    expectOk(await recordPot(cx, p, "baseline", { proofs }), `${label}: the baselines`);
    bases.push(...proofs);
  }
  const unit = unitOf(cx);
  const [b0, b1] = [await newBaker(cx, p), await newBaker(cx, p)];
  expectOk(await joinPot(cx, b0, p, 0, unit, { lock: live }), "join the first subject");
  expectOk(await joinPot(cx, b1, p, 1, 2n * unit, { lock: live }), "join the second subject");
  const late = await newBaker(cx, p);
  const hit = percent ? (LIVE.SOL! * 110n) / 100n + 1n : targets[1]! + E8;
  const touched = await touchAndClose(cx, p, symbols, 1, hit, async () => {
    expectRefusal(
      await joinPot(cx, late, p, 0, unit, { lock: live }),
      "PotLocked",
      `${label}: a joiner after the touch`,
    );
  });
  const pot = await resolvePot(cx, p);
  check(pot.resolvedAt < pot.deadlineAt, `${label}: decided before the deadline`);
  // The re-proof, subject by subject (a baseline before its measure): a percent race's three baselines and SOL's touch, or SOL's touch alone.
  const contest = percent ? [bases[0]!, bases[1]!, touched.proof, bases[2]!] : [touched.proof];
  return finish(cx, p, 0b010, usdc ? "window" : { contest });
}

export const raceRuns: Record<string, Scenario> = {
  "85": (w, usdc) => run(w, usdc, "question 85", ["BTC", "SOL"], false, [100_000n * E8, 140n * E8]),
  "86": (w, usdc) => run(w, usdc, "question 86", ["BTC", "SOL", "ETH"], true, [1_000n, 1_000n, 1_000n]),
};
