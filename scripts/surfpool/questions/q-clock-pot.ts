/**
 * Purpose: question 76 on the surfnet, in SOL and USDC (F5 ranges on the Clock, QUESTION-FORMATS-SPEC 6.5): "a devnet epoch's
 *          average slot time, in four ranges" (below 400 ms, 400 to 500, 500 to 600, 600 and above). The surfnet runs at 450 ms a
 *          slot, so epoch 1,217 lasts 194,400 s and its average is 450 ms: the second range. The baseline is epoch E0 + 1's
 *          start read in E0 + 1, the measure E0 + 2's read in E0 + 2 (the Clock sysvar is the proof account of both), joins stay
 *          open until E0 + 1 starts, and the pot is reviewed, paid and closed. The LiteSVM reference is
 *          tests/brot/questions-pot-clock.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import { Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk } from "../../validator/rpc";
import { joinPot, newBaker, openPot, readPotCake, recordPot, resolvePot, unitOf } from "./pot-flow";
import { finish, potStart } from "./q-pot";
import type { Scenario } from "./scenarios";
import { check, pin, travel, type QWorld } from "./world";

const E0 = 1_216n;
const SLOTS = 432_000n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

async function q76(w: QWorld, usdc: boolean) {
  const cx = await potStart(w, usdc, [Format.Ranges], [SubjectSource.Clock]);
  const c0 = await travel(w, { slot: E0 * SLOTS + 100_000n });
  pin(w);
  const s0 = c0.unixTimestamp - (100_000n * BigInt(w.slotMs)) / 1_000n;
  const epochSecs = (SLOTS * BigInt(w.slotMs)) / 1_000n;
  const ask: PotAsk = {
    format: Format.Ranges,
    answerCount: 4,
    subjects: [{ source: SubjectSource.Clock }],
    deadlineAt: onGrid(s0 + 3n * epochSecs - 3_600n),
    values: [400n, 500n, 600n],
    epochStart: E0 + 1n,
    epochEnd: E0 + 2n,
  };
  const p = await openPot(cx, ask, "question 76");
  const unit = unitOf(cx);
  for (let i = 0; i < 4; i++)
    expectOk(await joinPot(cx, await newBaker(cx, p), p, i, BigInt(i + 1) * unit), `join range ${i}`);
  await travel(w, { slot: (E0 + 1n) * SLOTS + 10n });
  expectOk(await recordPot(cx, p, "baseline", {}), "question 76: epoch E0 + 1's start");
  await travel(w, { slot: (E0 + 2n) * SLOTS + 10n });
  expectOk(await recordPot(cx, p, "measure", {}), "question 76: epoch E0 + 2's start");
  await resolvePot(cx, p);
  const cake = await readPotCake(cx, p.cake);
  check(
    cake.records[0]!.measure >= 449n && cake.records[0]!.measure <= 450n,
    `question 76: the average slot time is ${cake.records[0]!.measure} ms (surfnet slot time ${w.slotMs} ms)`,
  );
  // The Clock has nothing a later read can prove: the empty page goes to stage 2 and the admin confirms.
  return finish(cx, p, 0b0010, usdc ? "window" : { contest: [], escalate: true });
}

export const clockPotRuns: Record<string, Scenario> = { "76": q76 };
