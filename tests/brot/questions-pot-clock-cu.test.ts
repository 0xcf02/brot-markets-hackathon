/**
 * Purpose: a join on a pot whose join reads more than the Cake's state (QUESTION-FORMATS-SPEC 1.0.5 section 13; Sprint
 *          50): a Clock question (F5) locks by the Clock's epoch, which the join reads from the sysvar, so its first join
 *          is measured against today's first join plus 15%, the least of 24 runs. A Pyth level or an F4 pot reads nothing
 *          more (`questions-pot-cu.test.ts`). The largest `pot_open` this build opens is the eight-subject F4 there
 *          (74,444 CU against 220,000, 743 bytes against 1,232 in SOL). Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { onGrid } from "./questions-cake-kit";
import { clockAt, E0, firstSlot } from "./questions-clock-kit";
import { todaysJoin } from "./questions-pot-cu";
import { potJoinIx } from "./questions-pot-flow";
import { ask, openPot, PotFormat, potWorld } from "./questions-pot-kit";
import { setMainnetEpochSchedule } from "./readers";
import { expectOk, fundedWallet, now, send } from "./setup";

const RUNS = 24;

async function clockJoin() {
  const w = await potWorld({ formats: 0b1111, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: firstSlot(E0) + 100_000n, epoch: E0, unix: t, start: s0 });
  const a = ask(w, {
    clock: true,
    format: PotFormat.Ranges,
    answerCount: 4,
    values: [400n, 500n, 600n],
    epochStart: E0 + 1n,
    epochEnd: E0 + 2n,
    deadlineAt: onGrid(s0 + 3n * 172_800n),
  });
  const at = await openPot(w, a);
  expectOk(at.sent);
  const sent = await send(w, [await potJoinIx(w, await fundedWallet(w, 100n), at, 1, P.SOL)]);
  if (!sent.ok) throw new Error(`refused: ${sent.error}`);
  return Number(sent.computeUnits);
}

describe("pot clock join budget", () => {
  test("a Clock pot's first join is at most today's first join plus 15%", async () => {
    const units: number[] = [];
    for (let i = 0; i < RUNS; i++) units.push(await clockJoin());
    const mine = Math.min(...units);
    const today = (await todaysJoin()).sol;
    console.log(`clock pot join: ${mine} CU, today's ${today} CU, line ${Math.floor((today * 115) / 100)} CU`);
    expect(mine * 100 <= today * 115).toBe(true);
  }, 600_000);
});
