/**
 * Purpose: questions 90 and 93 on the surfnet, in SOL and USDC (F9, "when", QUESTION-FORMATS-SPEC 6.9, on the Clock): 90 "in which
 *          period does devnet pass slot N" and 93 "which day does epoch N + 1 start", each in periods of a day (before the first
 *          day, the second, the third, or not by the deadline). The surfnet runs at 400 ms a slot; the world is put 100,000 slots
 *          into epoch 1,216, the clock is travelled to the crossing, `cake_record` of kind "crossing" reads the Clock itself, and
 *          the pot resolves, is reviewed, paid and closed. The LiteSVM reference is tests/brot/questions-when.test.ts and
 *          questions-when-epoch.test.ts.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import { Format, SubjectSource, type PotAsk } from "@brot/sdk/read";

import { expectOk } from "../../validator/rpc";
import { joinPot, newBaker, openPot, recordPot, resolvePot, unitOf } from "./pot-flow";
import { finish, potStart } from "./q-pot";
import type { Scenario } from "./scenarios";
import { check, pin, travel, type QWorld } from "./world";

const DAY = 86_400n;
const E0 = 1_216n;
const SLOTS = 432_000n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

async function run(w: QWorld, usdc: boolean, label: string, epoch: boolean) {
  const cx = await potStart(w, usdc, [Format.When], [SubjectSource.Clock]);
  const c0 = await travel(w, { slot: E0 * SLOTS + 100_000n });
  if (epoch) pin(w);
  const t = c0.unixTimestamp;
  const slotN = c0.slot + 300_000n;
  const bounds = [t + DAY, t + 2n * DAY];
  const ask: PotAsk = {
    format: Format.When,
    answerCount: bounds.length + 2,
    subjects: [{ source: SubjectSource.Clock, field: epoch ? 1 : 0 }],
    deadlineAt: onGrid(t + 3n * DAY),
    values: [...bounds, 0n, 0n, 0n, 0n, 0n, epoch ? 0n : slotN],
    ...(epoch ? { epochStart: E0 + 1n } : {}),
  };
  const p = await openPot(cx, ask, label);
  const unit = unitOf(cx);
  for (let i = 0; i < 3; i++)
    expectOk(await joinPot(cx, await newBaker(cx, p), p, i, BigInt(i + 1) * unit), `join ${i}`);
  const at = await travel(w, { slot: epoch ? (E0 + 1n) * SLOTS + 250_000n : slotN + 3n });
  check(at.unixTimestamp < ask.deadlineAt, `${label}: the crossing is read before the deadline`);
  expectOk(await recordPot(cx, p, "crossing", { subjects: [0] }), `${label}: the crossing`);
  await resolvePot(cx, p);
  return finish(cx, p, 0b0010, usdc ? "window" : { contest: [], escalate: true });
}

export const whenRuns: Record<string, Scenario> = {
  "90": (w, usdc) => run(w, usdc, "question 90", false),
  "93": (w, usdc) => run(w, usdc, "question 93", true),
};
