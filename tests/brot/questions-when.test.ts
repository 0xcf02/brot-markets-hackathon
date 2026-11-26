/**
 * Purpose: F9 "when" on the Clock (questions 90 and 93) through the binary in LiteSVM, in SOL and in USDC
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.9 and 15; Sprint 51): the period in which the cluster passes a slot
 *          (the crossing's interval, a boundary inside it making both periods win, a late read across a boundary voiding as
 *          the house's failure) and the day an epoch starts (exact), "not by the deadline", the lock at the crossing by the
 *          Clock alone, the record's window, and the birth check against both paces. Needs the SBF build. Filter:
 *          `bun test tests/ -t "when"`.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { onGrid } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { closeOut } from "./questions-new-kit";
import { clockAt, E0, firstSlot, S0 } from "./questions-clock-kit";
import { joinPot } from "./questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { setMainnetEpochSchedule } from "./readers";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

import { AHEAD, crossAt, DAY, FORMATS, opened, resolved } from "./questions-when-kit";

describe("when", () => {
  test("a slot's crossing is an interval: every period it touches wins, a boundary exactly at its start does not", async () => {
    // The first read is 3 slots past N: the crossing lies in [T - 3, T] (CLOCK_MAX_SLOT_MS is 1,000).
    const cases: [string, bigint, number][] = [
      ["inside the second period", 100_000n, 0b0010],
      ["a boundary inside the interval", DAY * 2n + 1n, 0b0110],
      ["the interval starts on the boundary", DAY * 2n + 3n, 0b0100],
      ["one second before the boundary's start", DAY * 2n + 2n, 0b0110],
      ["before the first boundary", 3_600n, 0b0001],
    ];
    for (const [label, after, winners] of cases) {
      const o = await opened();
      expectOk(await crossAt(o, o.slot + 3n, o.t + after));
      const cake = await resolved(o);
      expect([label, cake.winners, cake.info_at]).toEqual([label, winners, o.t + after - 3n]);
    }
  });

  test("a late read whose widened interval reaches a boundary the narrow one does not voids as the house's failure", async () => {
    const edge = DAY * 2n + 200n;
    // 150 slots late is not late: the narrow interval [T - 150, T] lies past the boundary, so the third period wins.
    const fine = await opened();
    expectOk(await crossAt(fine, fine.slot + 150n, fine.t + edge));
    expect((await resolved(fine)).winners).toBe(0b0100);
    // 151 slots late, T = boundary + 200: narrow [T - 151, T] past it, widened [T - 302, T] across it.
    const late = await opened();
    expectOk(await crossAt(late, late.slot + 151n, late.t + edge));
    const cake = await resolved(late);
    expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.MissedWindow]);
    // A late read that both intervals place in one period decides.
    const same = await opened();
    expectOk(await crossAt(same, same.slot + 151n, same.t + 100_000n));
    expect((await resolved(same)).winners).toBe(0b0010);
  });

  test("not by the deadline: certain at the deadline when the target was not reached, a void when it was and nobody recorded", async () => {
    const none = await opened();
    clockAt(none.w, { slot: none.slot - 1n, epoch: E0, unix: none.deadline, start: none.s0 });
    expect((await resolved(none)).winners).toBe(0b1000);
    // Before the deadline, with the target not reached, nothing is decided.
    const early = await opened();
    clockAt(early.w, { slot: early.slot - 1n, epoch: E0, unix: early.deadline - 1n, start: early.s0 });
    expectError(await send(early.w, [cakeResolveIx(early.at.cake, early.at.pot)]), "NotResolvableYet");
    // The target is reached and nobody records inside the grace after the deadline.
    const missed = await opened();
    clockAt(missed.w, { slot: missed.slot + 5n, epoch: E0, unix: missed.deadline + 100n, start: missed.s0 });
    expectError(await send(missed.w, [cakeResolveIx(missed.at.cake, missed.at.pot)]), "NotResolvableYet");
    clockAt(missed.w, { slot: missed.slot + 5n, epoch: E0, unix: missed.deadline + 301n, start: missed.s0 });
    const cake = await resolved(missed);
    expect([cake.state, cake.void_reason]).toEqual([2, P.VoidReason.MissedWindow]);
  });

  test("the record: not before the slot, once, and only inside the grace after the deadline", async () => {
    const o = await opened();
    expectError(await crossAt(o, o.slot - 1n, o.t + 1_000n), "ClockNotCrossed");
    expectOk(await crossAt(o, o.slot, o.t + 1_000n));
    expectError(await crossAt(o, o.slot + 1n, o.t + 1_001n), "RecordAlreadyMade");
    const late = await opened();
    expectError(await crossAt(late, late.slot + 400_000n, late.deadline + 301n), "RecordOutOfWindow");
    // `what` 4 reads no account and a zero `at`.
    const w = await opened();
    clockAt(w.w, { slot: w.slot + 1n, epoch: E0, unix: w.t + 1_000n, start: w.s0 });
    expectError(await send(w.w, [cakeRecordIx(w.at.cake, w.at.pot, 4, 0b1, [], 60n)]), "BadInstructionData");
    expectError(await send(w.w, [cakeRecordIx(w.at.cake, w.at.pot, 4, 0b11, [], 0n)]), "BadInstructionData");
  });

  test("joins lock when the Clock reaches the target, by the Clock alone", async () => {
    const o = await opened();
    const baker = await fundedWallet(o.w, 100n);
    expectOk(await joinPot(o.w, baker, o.at, 0, P.SOL));
    clockAt(o.w, { slot: o.slot - 1n, epoch: E0, unix: o.t + 60n, start: o.s0 });
    expectOk(await joinPot(o.w, baker, o.at, 1, P.SOL));
    clockAt(o.w, { slot: o.slot, epoch: E0, unix: o.t + 61n, start: o.s0 });
    expectError(await joinPot(o.w, baker, o.at, 1, P.SOL), "PotLocked");
  });

  test("the birth: a target already passed, and an answer no pace can reach, are refused", async () => {
    const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
    setMainnetEpochSchedule(w.client);
    const t = now(w.client);
    clockAt(w, { slot: S0, epoch: E0, unix: t, start: t - 40_000n });
    const open = async (slot: bigint, bounds: bigint[], days = 3n) =>
      (
        await openPot(
          w,
          ask(w, {
            clock: true,
            format: PotFormat.When,
            answerCount: bounds.length + 2,
            values: [...bounds, ...Array<bigint>(7 - bounds.length).fill(0n), slot],
            marks: [{ field: 0 }],
            deadlineAt: onGrid(t + days * DAY),
          }),
        )
      ).sent;
    expectError(await open(S0, [t + DAY, t + 2n * DAY]), "AnswerCertainAtBirth");
    // The first period ends before the target can arrive at the fastest pace: its answer is impossible.
    expectError(await open(S0 + AHEAD, [t + 3_600n, t + 2n * DAY]), "AnswerImpossibleAtBirth");
    // "Not by the deadline" is impossible when the slowest pace reaches the target before it.
    expectError(await open(S0 + AHEAD, [t + DAY, t + 2n * DAY], 5n), "AnswerImpossibleAtBirth");
    for (const bounds of [
      [t + 2n * DAY, t + DAY],
      [t + DAY, t + DAY],
      [t + DAY, t + 4n * DAY],
      [0n, t + DAY],
    ]) {
      expectError(await open(S0 + AHEAD, bounds), "CakeContentInvalid");
    }
    expectOk(await open(S0 + AHEAD, [t + DAY, t + 2n * DAY]));
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: question 90 opens, takes joins, records its crossing, resolves, is reviewed, tallied, settled and closed to the last unit`, async () => {
      const o = await opened({ usdc });
      const unit = usdc ? 10n * USD : P.SOL;
      const bakers = [];
      for (let i = 0; i < 3; i++) bakers.push(usdc ? await usdcBaker(o.w) : await fundedWallet(o.w, 1_000n));
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(o.w, b, o.at, i, BigInt(i + 1) * unit));
      expectOk(await crossAt(o, o.slot + 3n, o.t + 100_000n));
      expect((await resolved(o)).winners).toBe(0b0010);
      await closeOut(o.w, o.at, bakers, usdc);
    });
  }
});
