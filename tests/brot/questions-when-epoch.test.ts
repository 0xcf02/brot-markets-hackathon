/**
 * Purpose: F9 "when" on the day an epoch starts (question 93) through the binary in LiteSVM, in SOL and in USDC
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.9; Sprint 51): the start is exact, the record's window, the lock at
 *          the epoch's start and the pot from its opening to its close. Split out of `questions-when.test.ts`. Needs the SBF
 *          build. Filter: `bun test tests/ -t "when: an epoch"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx } from "./questions-cake-flow";
import { clockAt, E0, firstSlot, S0 } from "./questions-clock-kit";
import { closeOut } from "./questions-new-kit";
import { joinPot } from "./questions-pot-flow";
import { DAY, opened, resolved, type Opened } from "./questions-when-kit";
import { expectError, expectOk, fundedWallet, send } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

describe("when: an epoch's start", () => {
  const start = (o: Opened, after: bigint) => o.t + after;
  /** The cluster in epoch `epoch` that began at `began`, the read at `began + 2`. */
  const readAt = async (o: Opened, epoch: bigint, began: bigint) => {
    clockAt(o.w, { slot: firstSlot(epoch) + 5n, epoch, unix: began + 2n, start: began });
    return send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 4, 0b1, [], 0n)]);
  };

  test("the start is exact: its period wins alone, a boundary at the start belongs to the period after it", async () => {
    for (const [after, winners] of [
      [100_000n, 0b0010],
      [DAY * 2n - 1n, 0b0010],
      [DAY * 2n, 0b0100],
      [3_600n * 18n, 0b0001],
    ] as const) {
      const o = await opened({ epoch: true });
      expectOk(await readAt(o, E0 + 1n, start(o, after)));
      const cake = await resolved(o);
      expect([after, cake.winners, cake.info_at]).toEqual([after, winners, start(o, after)]);
    }
  });

  test("the record: not before the epoch, not after it; a start nobody records is the house's failure", async () => {
    const early = await opened({ epoch: true });
    clockAt(early.w, { slot: S0 + 10n, epoch: E0, unix: early.t + 10n, start: early.s0 });
    expectError(await send(early.w, [cakeRecordIx(early.at.cake, early.at.pot, 4, 0b1, [], 0n)]), "ClockNotCrossed");
    const past = await opened({ epoch: true });
    expectError(await readAt(past, E0 + 2n, start(past, 2n * DAY)), "RecordOutOfWindow");
    const cake = await resolved(past);
    expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.MissedWindow]);
  });

  test("the birth: an epoch that has started is no question, and the next one is", async () => {
    expectError((await opened({ epoch: true, epochStart: E0 })).at.sent, "AnswerCertainAtBirth");
    expectOk((await opened({ epoch: true })).at.sent);
  });

  test("joins lock when the epoch starts; the pot waits for its start before the deadline", async () => {
    const o = await opened({ epoch: true });
    const baker = await fundedWallet(o.w, 100n);
    expectOk(await joinPot(o.w, baker, o.at, 0, P.SOL));
    clockAt(o.w, { slot: firstSlot(E0 + 1n), epoch: E0 + 1n, unix: start(o, 100_000n), start: start(o, 100_000n) });
    expectError(await joinPot(o.w, baker, o.at, 1, P.SOL), "PotLocked");
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: question 93 opens, records the day, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const o = await opened({ epoch: true, usdc });
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [];
      for (let i = 0; i < 3; i++) bakers.push(usdc ? await usdcBaker(o.w) : await fundedWallet(o.w, 1_000n));
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(o.w, b, o.at, i, BigInt(i + 1) * unit));
      expectOk(await readAt(o, E0 + 1n, start(o, 100_000n)));
      expect((await resolved(o)).winners).toBe(0b0010);
      await closeOut(o.w, o.at, bakers, usdc);
    });
  }
});
