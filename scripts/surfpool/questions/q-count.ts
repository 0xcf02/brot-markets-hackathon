/**
 * Purpose: questions 97 and 98 on the surfnet, in SOL and USDC: 97 "how many of the feeds end higher than at the opening"
 *          (F10, QUESTION-FORMATS-SPEC 6.10: three count ranges, 0, 1 and 2 or 3) and 98 "the order of the changes" (F11, 6.11: the
 *          six orders of three subjects). The question names the three feeds the devnet build records (BTC, SOL and ETH; the
 *          catalogue's BONK, WIF, PUMP, FARTCOIN and JUP are refused in a Cake, QUESTION-FORMATS-SPEC 3.2). A baseline at the
 *          opening's minute and a measure at the deadline of each feed, the review, the pay-out and the close. The LiteSVM
 *          reference is tests/brot/questions-new-formats.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import { Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk } from "../../validator/rpc";
import { joinPot, newBaker, openPot, resolvePot, unitOf } from "./pot-flow";
import { E8, feedOf } from "./prices";
import { finish, potStart, recordAll, weekAhead } from "./q-pot";
import type { Scenario } from "./scenarios";
import { advance, nowOf, type QWorld } from "./world";

const SYMBOLS = ["BTC", "SOL", "ETH"];
const subjects = SYMBOLS.map((s) => ({ source: SubjectSource.PythPrice, feedIndex: feedOf(s).index }));
const FROM = [100n * E8, 100n * E8, 100n * E8];

/** Opens `ask`, takes the joins (`answers[i]` for baker i, `i + 1` units), records, resolves, and pays out to the close. */
async function run(
  w: QWorld,
  usdc: boolean,
  label: string,
  format: Format,
  over: Partial<PotAsk>,
  answers: number[],
  to: bigint[],
  winners: number,
) {
  const cx = await potStart(w, usdc, [format]);
  const ask: PotAsk = { format, subjects, deadlineAt: await weekAhead(w), answerCount: 3, ...over };
  const p = await openPot(cx, ask, label);
  const unit = unitOf(cx);
  for (const [i, answer] of answers.entries())
    expectOk(await joinPot(cx, await newBaker(cx, p), p, answer, BigInt(i + 1) * unit), `join answer ${answer}`);
  const bases = await recordAll(cx, p, "baseline", SYMBOLS, FROM);
  await advance(w, ask.deadlineAt + 30n - (await nowOf(w)));
  const measures = await recordAll(cx, p, "measure", SYMBOLS, to);
  await resolvePot(cx, p);
  const contest = [0, 1, 2].flatMap((i) => [bases[i]!, measures[i]!]);
  return finish(cx, p, winners, usdc ? "window" : { contest });
}

export const countRuns: Record<string, Scenario> = {
  // Ranges {0}, {1} and {2 or 3} of the feeds that rose (M = 0); BTC +10%, SOL +20%, ETH -10%: two rose.
  "97": (w, usdc) =>
    run(
      w,
      usdc,
      "question 97",
      Format.HowMany,
      { values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, 0n] },
      [0, 1, 2],
      [110n * E8, 120n * E8, 90n * E8],
      0b100,
    ),
  // Six orders, highest first; +10%, +30%, +20% is subjects 1, 2, 0 (order 3); bakers on orders 0, 3, 3 and 5.
  "98": (w, usdc) =>
    run(
      w,
      usdc,
      "question 98",
      Format.Ranking,
      { answerCount: 6 },
      [0, 3, 3, 5],
      [110n * E8, 130n * E8, 120n * E8],
      0b001000,
    ),
};
