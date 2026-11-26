/**
 * Purpose: the results of Sprint 51's formats in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4 and 6.8 to
 *          6.11): `raceVerdict`, `whenVerdict`, `countWinners` and `rankWinners` (read/math/pot-verdicts.ts) computed from the Cake a
 *          LiteSVM world holds after its records, against the winners (or the void) `cake_resolve` stored: a race's earliest touch and its
 *          tie and "none", and its decisive minute; F9's crossing interval (every period it touches, a boundary exactly at its start not),
 *          a late read across a boundary voiding as the house's failure, and "not by the deadline"; F10's counts in their ranges, a change
 *          past M strictly and an equal end never; F11's six orders with ties. Needs the SBF build.
 *          Filter: `bun test tests/ -t "the new formats' results in the SDK"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import { Format, VoidReason } from "@brot/sdk/read";

import * as P from "../brot/program";
import { cakeResolveIx, cakeRecordIx } from "../brot/questions-cake-flow";
import { onGrid } from "../brot/questions-cake-kit";
import { readCake } from "../brot/questions-cake-read";
import { clockAt as setClock, E0, S0 } from "../brot/questions-clock-kit";
import { clockAt, installLive, raceAsk, resolveAtClose, touch, E8, type Feed } from "../brot/questions-new-kit";
import { joinPot } from "../brot/questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot, type PotAt } from "../brot/questions-pot-kit";
import { resolvePot } from "../brot/questions-pot-records";
import { setMainnetEpochSchedule } from "../brot/readers";
import { expectOk, fundedWallet, now, send, type World } from "../brot/setup";
import { raw } from "./pot-open-both";

const cakeOf = (w: World, at: PotAt) => R.viewCake(raw(w, at.cake)!);
const chainOf = (w: World): R.ChainTime => {
  const c = w.client.svm.getClock();
  return { slot: c.slot, epoch: c.epoch, unixTimestamp: c.unixTimestamp };
};
/** The result as the Cake stores it: a winners mask, or the void reason. */
const stored = (w: World, at: PotAt) => {
  const c = readCake(w, at.cake);
  return c.state === 2 ? { void: c.void_reason as number } : { winners: c.winners as number };
};
const said = (v: R.PotJudged) =>
  v.kind === "Void" ? { void: v.reason as number } : v.kind === "Winners" ? { winners: v.mask } : v;

const E = (n: bigint) => n * E8;
const HUNDRED = [E(100n), E(100n), E(100n)];

describe("the new formats' results in the SDK (continued)", () => {
  test("F9, when: the crossing's interval, a late read across a boundary, and not by the deadline", async () => {
    const DAY = 86_400n;
    const opened = async () => {
      const w = await potWorld({
        formats: (1 << Format.MultipleChoice) | (1 << Format.When),
        sources: 1 << 4,
      });
      setMainnetEpochSchedule(w.client);
      const t = now(w.client);
      const s0 = t - 40_000n;
      setClock(w, { slot: S0, epoch: E0, unix: t, start: s0 });
      const slot = S0 + 300_000n;
      const a = ask(w, {
        clock: true,
        format: PotFormat.When,
        answerCount: 4,
        values: [t + DAY, t + 2n * DAY, 0n, 0n, 0n, 0n, 0n, slot],
        marks: [{ field: 0 }],
        deadlineAt: onGrid(t + 3n * DAY),
      });
      const at = await openPot(w, a);
      expectOk(at.sent);
      return { w, at, t, s0, slot, deadline: readPot(w, at.pot).deadline_at as bigint };
    };
    type Opened = Awaited<ReturnType<typeof opened>>;
    const cross = (o: Opened, late: bigint, after: bigint) => {
      setClock(o.w, { slot: o.slot + late, epoch: E0, unix: o.t + after, start: o.s0 });
      return send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 4, 0b1, [], 0n)]);
    };
    const judged = async (o: Opened) => {
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
      expect(said(R.whenVerdict(cakeOf(o.w, o.at), chainOf(o.w)))).toEqual(stored(o.w, o.at));
      return stored(o.w, o.at);
    };
    const cases: [bigint, bigint, number][] = [
      [3n, 100_000n, 0b0010],
      [3n, DAY * 2n + 1n, 0b0110],
      [3n, DAY * 2n + 3n, 0b0100],
      [3n, DAY * 2n + 2n, 0b0110],
      [3n, 3_600n, 0b0001],
      [150n, DAY * 2n + 200n, 0b0100],
      [151n, 100_000n, 0b0010],
    ];
    for (const [late, after, winners] of cases) {
      const o = await opened();
      expectOk(await cross(o, late, after));
      expect([late, after, await judged(o)]).toEqual([late, after, { winners }]);
    }
    // 151 slots late, the widened interval across the second boundary: the house's failure.
    const lateOne = await opened();
    expectOk(await cross(lateOne, 151n, DAY * 2n + 200n));
    expect(await judged(lateOne)).toEqual({ void: VoidReason.MissedWindow });
    // Not by the deadline: the target was not reached by then.
    const none = await opened();
    setClock(none.w, { slot: none.slot - 1n, epoch: E0, unix: none.deadline, start: none.s0 });
    expect(await judged(none)).toEqual({ winners: 0b1000 });
    // The target was reached and nobody recorded inside the grace after the deadline: MissedWindow.
    const missed = await opened();
    setClock(missed.w, { slot: missed.slot + 5n, epoch: E0, unix: missed.deadline + 301n, start: missed.s0 });
    expect(await judged(missed)).toEqual({ void: VoidReason.MissedWindow });
  });
});
