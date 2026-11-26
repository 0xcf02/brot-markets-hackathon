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

describe("the new formats' results in the SDK", () => {
  test("F10 how many and F11 the ranking: the same range and the same orders as the program", async () => {
    const formats = (1 << Format.MultipleChoice) | (1 << Format.HowMany) | (1 << Format.Ranking);
    const run = async (a: (w: World) => ReturnType<typeof ask>, to: bigint[]) => {
      const w = await potWorld({ formats });
      const at = await openPot(w, a(w), "paid");
      expectOk(at.sent);
      expectOk(await joinPot(w, await fundedWallet(w, 10n), at, 0, P.SOL));
      await resolvePot(w, at, HUNDRED, to);
      return { w, at };
    };
    const count =
      (m: bigint, down = false) =>
      (w: World) =>
        ask(w, {
          format: PotFormat.HowMany,
          answerCount: 3,
          values: [1n, 2n, 0n, 0n, 0n, 0n, 0n, m],
          orderDesc: down ? 1 : 0,
        });
    const counts: [bigint, boolean, bigint[]][] = [
      [0n, false, [E(110n), E(100n), E(90n)]],
      [0n, false, [E(110n), E(120n), E(90n)]],
      [0n, false, [E(100n), E(100n), E(90n)]],
      [500n, false, [E(105n), E(105n) + 1n, E(90n)]],
      [0n, true, [E(90n), E(95n), E(100n)]],
      [500n, true, [E(90n), E(95n), E(100n)]],
      [500n, true, [E(95n), E(96n), E(100n)]],
    ];
    for (const [m, down, to] of counts) {
      const { w, at } = await run(count(m, down), to);
      const got: unknown[] = [m, down, to, { winners: R.countWinners(cakeOf(w, at)) }];
      expect(got).toEqual([m, down, to, stored(w, at)]);
    }
    const rank = (down: boolean) => (w: World) =>
      ask(w, { format: PotFormat.Ranking, answerCount: 6, orderDesc: down ? 1 : 0 });
    const ranks: [boolean, bigint[]][] = [
      [false, [E(110n), E(130n), E(120n)]],
      [true, [E(110n), E(130n), E(120n)]],
      [false, [E(110n), E(110n), E(120n)]],
      [false, HUNDRED],
      [false, [E(130n), E(120n), E(110n)]],
      [false, [E(110n), E(120n), E(130n)]],
    ];
    for (const [down, to] of ranks) {
      const { w, at } = await run(rank(down), to);
      const got: unknown[] = [down, to, { winners: R.rankWinners(cakeOf(w, at)) }];
      expect(got).toEqual([down, to, stored(w, at)]);
    }
  });

  test("F8, a race: the earliest touch, a tie, none by the deadline, its decisive minute and the book's close", async () => {
    const FEEDS: Feed[] = ["BTC", "SOL"];
    const opened = async () => {
      const w = await potWorld({ formats: (1 << Format.MultipleChoice) | (1 << Format.Race) });
      const live = await installLive(w, FEEDS);
      const a = raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets: [E(100_000n), E(140n)] });
      const at = await openPot(w, a, "paid", { extra: live });
      expectOk(at.sent);
      expectOk(await joinPot(w, await fundedWallet(w, 10n), at, 2, P.SOL, { live }));
      const pot = readPot(w, at.pot);
      return { w, at, opens: BigInt(pot.opens_at as bigint), deadline: pot.deadline_at as bigint };
    };
    const check = async (w: World, at: PotAt) => {
      expectOk(await resolveAtClose(w, at));
      const cake = cakeOf(w, at);
      expect(said(R.raceVerdict(cake, chainOf(w).unixTimestamp))).toEqual(stored(w, at));
      expect(R.raceDecisive(cake)).toBe(cake.eventAt);
      return cake;
    };
    // SOL touches alone: it wins at its minute.
    const one = await opened();
    const t0 = one.opens + 1_200n;
    clockAt(one.w, t0 + 30n);
    expectOk(await touch(one.w, one.at, 1, "SOL", t0, E(141n)));
    expect((await check(one.w, one.at)).eventAt).toBe(t0);
    // The same minute for another subject ties; an earlier minute replaces the first while the book is open.
    const tie = await opened();
    clockAt(tie.w, t0 + 300n);
    expectOk(await touch(tie.w, tie.at, 1, "SOL", t0 + 120n, E(141n)));
    expectOk(await touch(tie.w, tie.at, 1, "SOL", t0, E(141n)));
    expectOk(await touch(tie.w, tie.at, 0, "BTC", t0, E(100_001n)));
    expect(R.raceEarliest(cakeOf(tie.w, tie.at))).toEqual({ at: t0, mask: 0b11 });
    expect(R.raceVerdict(cakeOf(tie.w, tie.at), chainOf(tie.w).unixTimestamp)).toEqual({ kind: "NotYet" });
    expect((await check(tie.w, tie.at)).winners).toBe(0b11);
    // None by the deadline: the last answer, decided when the hour after the deadline ends; its decisive minute is the deadline.
    const none = await opened();
    clockAt(none.w, none.deadline + 3_599n);
    expect(R.raceVerdict(cakeOf(none.w, none.at), chainOf(none.w).unixTimestamp)).toEqual({ kind: "NotYet" });
    expect((await check(none.w, none.at)).eventAt).toBe(none.deadline);
    expect(R.raceDecisive(cakeOf(none.w, none.at))).toBe(none.deadline);
  });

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
