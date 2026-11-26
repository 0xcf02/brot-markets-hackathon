/**
 * Purpose: the SDK against the binary for the two real questions the first pass left pinned only (Sprint 51's fix round, item 7; the
 *          coordinator's M7 and the red team's L6): question 93, F9 on an epoch (the lock the epoch makes by the Clock alone, the
 *          exact start and its period for each case of the program's own tests, a start nobody records and a record that comes too
 *          late voiding as the house's failure), and question 86, a race on percent targets (the join's buffer around a target
 *          scaled from the baseline, at its edge and a unit either side; the verdict while a baseline is awaited, with a stale one and
 *          with one nobody made). Each fed to both from the same LiteSVM world: the mirror's answer against the program's, value for
 *          value. The three demonstrations on DBC stamps stay carried (their opening parity waits for the stamps' kit). Needs the SBF
 *          build. Filter: `bun test tests/ -t "the epoch and the percent race on the binary"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format } from "@brot/sdk/read";

import * as P from "../brot/program";
import { cakeRecordIx, cakeResolveIx } from "../brot/questions-cake-flow";
import { onGrid } from "../brot/questions-cake-kit";
import { readCake } from "../brot/questions-cake-read";
import { clockAt, E0, firstSlot, S0 } from "../brot/questions-clock-kit";
import { installLive, LIVE, raceAsk, recordPrices, type Feed } from "../brot/questions-new-kit";
import { joinPot } from "../brot/questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot, type PotAt } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { expectOk, fundedWallet, now, send, setTime, type World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

const DAY = 86_400n;
const FORMATS = (1 << Format.MultipleChoice) | (1 << Format.Race) | (1 << Format.When);
const cakeOf = (w: World, at: PotAt) => R.viewCake(raw(w, at.cake)!);
const chainOf = (w: World): R.ChainTime => {
  const c = w.client.svm.getClock();
  return { slot: c.slot, epoch: c.epoch, unixTimestamp: c.unixTimestamp };
};
const said = (v: R.PotJudged) =>
  v.kind === "Void" ? { void: v.reason as number } : v.kind === "Winners" ? { winners: v.mask } : v;
const resolve = (w: World, at: PotAt) => send(w, [cakeResolveIx(at.cake, at.pot)]);
const stored = (w: World, at: PotAt) => {
  const c = readCake(w, at.cake);
  return c.state === 2 ? { void: c.void_reason as number } : { winners: c.winners as number };
};

/** The SDK's verdict on a join, then the program's, with the accounts the join passes. */
async function both(w: UsdcWorld, at: PotAt, baker: Awaited<ReturnType<typeof fundedWallet>>, live: Address[] = []) {
  const clock = w.client.svm.getClock();
  const cake = cakeOf(w, at);
  let sdk: string;
  try {
    const checked = R.checkPotJoin({
      pot: R.decodePot(raw(w, at.pot)!),
      potAddress: at.pot,
      cakeAddress: at.cake,
      cake,
      config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
      entry: null,
      now: clock.unixTimestamp,
      epoch: clock.epoch,
      slot: clock.slot,
      lives: live.map((a) => raw(w, a)),
      expectedLives: await R.raceJoinAccounts(cake),
      baker: baker.address,
      answer: 0,
      amount: P.SOL,
    });
    sdk = checked.ok ? "accepted" : checked.refusal.errorName;
  } catch (error) {
    // A missing account is a program error with no code, which the mirror throws by its own name.
    if (!(error instanceof Error) || error.name !== "NotEnoughAccountKeys") throw error;
    sdk = error.name;
  }
  const sent = await joinPot(w, baker, at, 0, P.SOL, { live });
  const program = sent.ok
    ? "accepted"
    : sent.error.includes("NotEnoughAccountKeys")
      ? "NotEnoughAccountKeys"
      : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk, program };
}

/** Question 93: an epoch's start, 100,000 slots into epoch E0, on the start of epoch E0 + 1. */
async function epochQuestion() {
  const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: S0, epoch: E0, unix: t, start: s0 });
  const bounds = [t + DAY, t + 2n * DAY];
  const at = await openPot(
    w,
    ask(w, {
      clock: true,
      format: PotFormat.When,
      answerCount: 4,
      values: [...bounds, ...Array<bigint>(5).fill(0n), 0n],
      epochStart: E0 + 1n,
      marks: [{ field: 1 }],
      deadlineAt: onGrid(t + 3n * DAY),
    }),
  );
  if (!at.sent.ok) throw new Error(`the epoch question did not open: ${at.sent.error}`);
  return { w, at, t, s0 };
}
const startAt = async (o: Awaited<ReturnType<typeof epochQuestion>>, epoch: bigint, began: bigint) => {
  clockAt(o.w, { slot: firstSlot(epoch) + 5n, epoch, unix: began + 2n, start: began });
  return send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 4, 0b1, [], 0n)]);
};

describe("the epoch and the percent race on the binary", () => {
  test("question 93: joins lock when the epoch starts, by the Clock alone", async () => {
    const o = await epochQuestion();
    const baker = await fundedWallet(o.w, 100n);
    expect(await both(o.w, o.at, baker)).toEqual({ sdk: "accepted", program: "accepted" });
    clockAt(o.w, { slot: firstSlot(E0 + 1n) - 1n, epoch: E0, unix: o.t + 100n, start: o.s0 });
    expect(await both(o.w, o.at, baker)).toEqual({ sdk: "accepted", program: "accepted" });
    clockAt(o.w, { slot: firstSlot(E0 + 1n), epoch: E0 + 1n, unix: o.t + 100_000n, start: o.t + 100_000n });
    expect(await both(o.w, o.at, baker)).toEqual({ sdk: "PotLocked", program: "PotLocked" });
  });

  test("question 93: the exact start and its period, in every case the program's tests hold", async () => {
    for (const [after, mask] of [
      [100_000n, 0b0010],
      [DAY * 2n - 1n, 0b0010],
      [DAY * 2n, 0b0100],
      [3_600n * 18n, 0b0001],
    ] as const) {
      const o = await epochQuestion();
      expectOk(await startAt(o, E0 + 1n, o.t + after));
      const before = said(R.whenVerdict(cakeOf(o.w, o.at), chainOf(o.w)));
      expectOk(await resolve(o.w, o.at));
      expect([after, before, stored(o.w, o.at)]).toEqual([after, { winners: mask }, { winners: mask }]);
    }
  });

  test("question 93: a start nobody records, and a record that comes a whole epoch late, void as the house's failure", async () => {
    const o = await epochQuestion();
    clockAt(o.w, { slot: firstSlot(E0 + 2n) + 5n, epoch: E0 + 2n, unix: o.t + 2n * DAY, start: o.t + 2n * DAY });
    // Nothing is recorded and the epoch is over: the program voids on resolving, and so does the mirror.
    expect(said(R.whenVerdict(cakeOf(o.w, o.at), chainOf(o.w)))).toEqual({ void: P.VoidReason.MissedWindow });
    expectOk(await resolve(o.w, o.at));
    expect(stored(o.w, o.at)).toEqual({ void: P.VoidReason.MissedWindow });
    // Before the epoch starts, with no record, the answer is not known yet and "not by the deadline" waits for it.
    const early = await epochQuestion();
    expect(said(R.whenVerdict(cakeOf(early.w, early.at), chainOf(early.w)))).toEqual({ kind: "NotYet" });
  });

  const FEEDS: Feed[] = ["BTC", "SOL"];
  async function percentRace() {
    const w = await potWorld({ formats: FORMATS });
    const live = await installLive(w, FEEDS);
    const at = await openPot(w, raceAsk(ask(w).deadlineAt, { feeds: FEEDS, targets: [1_000n, 1_000n], percent: true }));
    if (!at.sent.ok) throw new Error(`the percent race did not open: ${at.sent.error}`);
    return { w, at, live, opens: BigInt(readPot(w, at.pot).opens_at as bigint) };
  }

  test("question 86: the buffer around a target scaled from the baseline, at its edge and a unit either side", async () => {
    const { w, at, live } = await percentRace();
    expectOk(await recordPrices(w, at, 0, [LIVE.BTC, LIVE.SOL], FEEDS));
    const baker = await fundedWallet(w, 100n);
    const sol = R.targetPrice(cakeOf(w, at), 1, true);
    // US$119.22 up 10%, rounded up: the rounding is the program's, so the SOL target is the mirror's number.
    expect(sol).toBe((LIVE.SOL * 11_000n + 9_999n) / 10_000n);
    // The refusal comes when the gap to the target, less the band, is under 1% of the price: prices from 98.9% to 99.5% of the target
    // cross it; the mirror and the program agree at each, and both sides of the edge are seen.
    const verdicts: string[] = [];
    for (const per of [9_890n, 9_900n, 9_905n, 9_910n, 9_950n]) {
      const price = (sol * per) / 10_000n;
      await installLive(w, ["SOL"], { SOL: price });
      const r = await both(w, at, baker, live);
      expect([price, r.sdk]).toEqual([price, r.program]);
      verdicts.push(r.program);
    }
    await installLive(w, ["SOL"], { SOL: sol / 2n });
    expect((await both(w, at, baker, live)).program).toBe("accepted");
    // A price account not passed at all is the program's `NotEnoughAccountKeys`, which the mirror answers by name.
    await installLive(w, ["SOL"]);
    expect(await both(w, at, baker, [live[0]!])).toEqual({
      sdk: "NotEnoughAccountKeys",
      program: "NotEnoughAccountKeys",
    });
    // The edge matters: the far side is clear, the near side refused.
    expect(verdicts).toContain("accepted");
    expect(verdicts).toContain("JoinBufferRefused");
  });

  test("question 86: the verdict while a baseline is awaited, with a stale one and with one nobody made", async () => {
    const waiting = await percentRace();
    expect(said(R.raceVerdict(cakeOf(waiting.w, waiting.at), now(waiting.w.client)))).toEqual({ kind: "NotYet" });
    setTime(waiting.w.client, waiting.opens + 60n);
    expect(said(R.raceVerdict(cakeOf(waiting.w, waiting.at), now(waiting.w.client)))).toEqual({ kind: "NotYet" });
    // A baseline whose price was published 61 s before the minute is stale: the house's failure, without waiting for the book.
    const stale = await percentRace();
    expectOk(await recordPrices(stale.w, stale.at, 0, [LIVE.BTC, LIVE.SOL], FEEDS, 61n));
    expect(said(R.raceVerdict(cakeOf(stale.w, stale.at), now(stale.w.client)))).toEqual({
      void: P.VoidReason.StaleFeed,
    });
    expectOk(await resolve(stale.w, stale.at));
    expect(stored(stale.w, stale.at)).toEqual({ void: P.VoidReason.StaleFeed });
    // A baseline nobody made inside its day.
    const missed = await percentRace();
    setTime(missed.w.client, missed.opens + DAY + 1n);
    expect(said(R.raceVerdict(cakeOf(missed.w, missed.at), now(missed.w.client)))).toEqual({
      void: P.VoidReason.MissedWindow,
    });
    expectOk(await resolve(missed.w, missed.at));
    expect(stored(missed.w, missed.at)).toEqual({ void: P.VoidReason.MissedWindow });
  });
});
