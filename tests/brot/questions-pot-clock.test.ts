/**
 * Purpose: F5 on the Clock, question 76 "a devnet epoch's average slot time, in four ranges" (QUESTION-FORMATS-SPEC 1.0.5
 *          sections 3.4, 6.5 and 7.8; Sprint 50), through the binary in LiteSVM, in SOL and in USDC: the opening names the
 *          next epoch E and E + 1 and bounds in milliseconds that no pace can make impossible; the baseline is E's start,
 *          read in E, the measure `(start(E + 1) − start(E)) × 1,000 ÷ 432,000` read in E + 1; joins lock when E + 1
 *          starts, by the Clock alone; **a range includes its lower bound** (each bound pinned from both sides); stage 1
 *          re-reads the measure while E + 1 lasts. The pot is taken to its close, every unit at a named payee. Needs the
 *          SBF build. Filter: `bun test tests/ -t "pot clock"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { onGrid } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { clockAt, CLOCK_SYSVAR, E0, firstSlot } from "./questions-clock-kit";
import { joinPot, potConfirmIx, potContestIx, potRereadIx } from "./questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { entriesOf, gone, settleAll, total } from "./questions-pot-settle-kit";
import { setMainnetEpochSchedule } from "./readers";
import { expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

const BOUNDS = [400n, 500n, 600n];
const EPOCH_SECS = 172_800n;
type Over = { bounds?: bigint[]; start?: bigint; end?: bigint; late?: bigint };

/** The pot opened in epoch E0 on the next epoch, E0 + 1: its start at `S + 172,800` on a 400 ms pace. */
async function opened(usdc: boolean, o: Over = {}) {
  const w = await potWorld({ formats: 0b1111, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: firstSlot(E0) + 100_000n, epoch: E0, unix: t, start: s0 });
  // The deadline: the start of E0 + 3 at that pace, so entries stay open when E0 + 2 starts.
  const a = ask(w, {
    usdc,
    clock: true,
    format: PotFormat.Ranges,
    answerCount: (o.bounds ?? BOUNDS).length + 1,
    values: o.bounds ?? BOUNDS,
    epochStart: o.start ?? E0 + 1n,
    epochEnd: o.end ?? E0 + 2n,
    deadlineAt: onGrid(s0 + 3n * EPOCH_SECS + (o.late ?? 0n)),
  });
  const at = await openPot(w, a);
  return { w, at, s0 };
}

const record = async (
  w: Awaited<ReturnType<typeof opened>>["w"],
  at: Awaited<ReturnType<typeof opened>>["at"],
  what: 0 | 1,
) => send(w, [cakeRecordIx(at.cake, at.pot, what, 0b1, [CLOCK_SYSVAR])]);

/** E0 + 1 starts at `s1`: the baseline; E0 + 2 starts `dur` seconds later: the measure and the resolution. */
async function play(
  w: Awaited<ReturnType<typeof opened>>["w"],
  at: Awaited<ReturnType<typeof opened>>["at"],
  s0: bigint,
  dur: bigint,
) {
  const s1 = s0 + EPOCH_SECS;
  clockAt(w, { slot: firstSlot(E0 + 1n) + 10n, epoch: E0 + 1n, unix: s1 + 4n, start: s1 });
  expectOk(await record(w, at, 0));
  clockAt(w, { slot: firstSlot(E0 + 2n) + 10n, epoch: E0 + 2n, unix: s1 + dur + 4n, start: s1 + dur });
  expectOk(await record(w, at, 1));
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  return readCake(w, at.cake);
}

describe("pot clock", () => {
  test("a range includes its lower bound: each bound from both sides, in milliseconds", async () => {
    for (const [i, b] of BOUNDS.entries()) {
      for (const [dur, winner] of [
        [b * 432n - 1n, i],
        [b * 432n, i + 1],
      ] as const) {
        const { w, at, s0 } = await opened(false);
        const cake = await play(w, at, s0, dur);
        expect([b, dur, cake.winners, cake.records[0].measure]).toEqual([
          b,
          dur,
          1 << winner,
          dur >= b * 432n ? b : b - 1n,
        ]);
      }
    }
  });

  test("birth: the next epoch, the deadline in its window, bounds no pace can make impossible, canonical epochs", async () => {
    const cake = readCake((await opened(false)).w, (await opened(false)).at.cake);
    expect([cake.format, cake.answer_count, cake.content.epoch_start, cake.content.epoch_end]).toEqual([
      PotFormat.Ranges,
      4,
      E0 + 1n,
      E0 + 2n,
    ]);
    expectError((await opened(false, { start: E0 + 2n, end: E0 + 3n })).at.sent, "WindowOutOfRange");
    expectError((await opened(false, { start: E0 + 1n, end: E0 + 3n })).at.sent, "CakeContentInvalid");
    expectError((await opened(false, { late: 5n * EPOCH_SECS })).at.sent, "WindowOutOfRange");
    expectError((await opened(false, { bounds: [200n, 500n, 600n] })).at.sent, "AnswerImpossibleAtBirth");
    expectError((await opened(false, { bounds: [400n, 500n, 1_001n] })).at.sent, "AnswerImpossibleAtBirth");
    expectError((await opened(false, { bounds: [500n, 400n, 600n] })).at.sent, "CakeContentInvalid");
  });

  test("records and joins follow the epochs: the baseline in E, the measure in E + 1 after it, joins lock at E + 1", async () => {
    const { w, at, s0 } = await opened(false);
    const baker = await fundedWallet(w, 100n);
    expectError(await record(w, at, 1), "BaselineNotRecorded");
    expectError(await record(w, at, 0), "RecordOutOfWindow");
    expectOk(await joinPot(w, baker, at, 1, P.SOL));
    const s1 = s0 + EPOCH_SECS;
    clockAt(w, { slot: firstSlot(E0 + 1n) + 10n, epoch: E0 + 1n, unix: s1 + 4n, start: s1 });
    expectOk(await joinPot(w, baker, at, 2, P.SOL));
    expectOk(await record(w, at, 0));
    expectError(await record(w, at, 1), "RecordOutOfWindow");
    clockAt(w, { slot: firstSlot(E0 + 2n) + 10n, epoch: E0 + 2n, unix: s1 + 216_000n, start: s1 + 194_400n });
    expectError(await joinPot(w, baker, at, 3, P.SOL), "PotLocked");
  });

  test("stage 1 re-reads the measure while E + 1 lasts, and sends the question to stage 2 once it is over", async () => {
    for (const over of [false, true]) {
      const { w, at, s0 } = await opened(false);
      expectOk(await joinPot(w, await fundedWallet(w, 100n), at, 1, P.SOL));
      await play(w, at, s0, 450n * 432n);
      expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
      const ends = readPot(w, at.pot).contest_stage_ends_at as bigint;
      if (over) {
        // E + 2 has started: the epoch's start can no longer be read again.
        const s2 = s0 + EPOCH_SECS + 450n * 432n;
        clockAt(w, { slot: firstSlot(E0 + 3n) + 10n, epoch: E0 + 3n, unix: ends + 1n, start: s2 + EPOCH_SECS });
      } else {
        setTime(w.client, ends + 1n);
      }
      expectOk(await send(w, [await potRereadIx(at)]));
      const pot = readPot(w, at.pot);
      expect(over ? pot.contest_state : pot.final_at !== 0n).toBe(over ? 2 : true);
    }
  });

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: opens, takes joins, records, resolves, is tallied, settled and closed to the last unit`, async () => {
      const { w, at, s0 } = await opened(usdc);
      const unit = usdc ? 10n * USD : P.SOL;
      const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
      const bakers = [await baker(), await baker(), await baker(), await baker()];
      const wallets = [w.creator.address, ...bakers.map((b) => b.address)];
      for (const [i, b] of bakers.entries()) expectOk(await joinPot(w, b, at, i, BigInt(i + 1) * unit));
      const held = [at.pot, at.vault, at.cake, at.question];
      for (const e of await entriesOf(
        w,
        at,
        bakers.map((b) => b.address),
      ))
        held.push(e.entry, await P.potJoinPda(e.entry, 0));
      if (usdc) held.push(at.tokenVault);
      const mid = await total(w, wallets, held, usdc);
      const inVault = usdc ? tokenBalance(w, at.tokenVault) : 0n;
      await play(w, at, s0, 450n * 432n);
      expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      await settleAll(w, at, wallets.slice(1), { payer: w.creator.address });
      for (const a of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, a)).toBe(true);
      expect(await total(w, wallets, [], usdc)).toEqual({ sol: mid.sol, units: mid.units + inVault });
    });
  }
});
