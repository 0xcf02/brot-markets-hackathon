/**
 * Purpose: the keeper alone drives F9 "when" on the Clock (questions 90 and 93's shape) on LiteSVM, against lane qp's program
 *          (Sprint 51, lane qs; QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.9): the cluster passes slot N, the crossing duty
 *          (kind 9's timing duty on a stand-in subject) reads the Clock and sends `cake_record` `what` 4 with no account, in the
 *          first slot it sees past N; the Cake is then decidable and the keeper's `cake_resolve` is accepted; the period the
 *          crossing lies in wins; the pot is settled and closed to the last unit. An epoch's start is recorded inside the
 *          epoch. A target the cluster never reaches is "not by the deadline", resolved at the deadline with no record. Needs
 *          the SBF build.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { readChainTime } from "@brot/sdk/read";

import { onGrid } from "../../../tests/brot/questions-cake-kit";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { clockAt, E0, S0 } from "../../../tests/brot/questions-clock-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { setMainnetEpochSchedule } from "../../../tests/brot/readers";
import { expectOk, fundedWallet, now } from "../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../tests/brot/usdc-support";
import { createCrossings } from "../src/crossing-duty";
import { potKeeperOn } from "./kit/pot-keeper";
import { served } from "./kit/served";

const DAY = 86_400n;
const FORMATS = (1 << 2) | (1 << PotFormat.When);

/** A pot on slot N (`ahead` slots past the clock) or on the start of epoch E0 + 1, periods of a day, a three-day deadline. */
async function opened(o: { epoch?: boolean; ahead?: bigint; usdc?: boolean } = {}) {
  const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
  // The keeper first: the chain's transactions are read back from its RPC, so it must see the opening too (kit/served.ts).
  const k = await potKeeperOn(w, {});
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: S0, epoch: E0, unix: t, start: s0 });
  const bounds = [t + DAY, t + 2n * DAY];
  const slot = S0 + (o.ahead ?? 300_000n);
  const a = ask(w, {
    clock: true,
    usdc: o.usdc,
    format: PotFormat.When,
    answerCount: 4,
    values: [...bounds, 0n, 0n, 0n, 0n, 0n, o.epoch ? 0n : slot],
    ...(o.epoch ? { epochStart: E0 + 1n } : {}),
    marks: [{ field: o.epoch ? 1 : 0 }],
    deadlineAt: onGrid(t + 3n * DAY),
  });
  const baker = o.usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
  const wallets = [w.creator.address, baker.address];
  const before = await total(w, wallets, [], o.usdc === true); // every lamport in the wallets, the pot not yet opened
  const at = await openPot(w, a);
  expectOk(at.sent);
  expectOk(await joinPot(w, baker, at, 1, o.usdc ? 10n * USD : 1_000_000_000n));
  return {
    w,
    k,
    at,
    t,
    s0,
    slot,
    wallets,
    before,
    usdc: o.usdc === true,
    accounts: [at.pot, at.vault, at.cake, at.question],
  };
}
type Opened = Awaited<ReturnType<typeof opened>>;

/** The keeper over `o`'s world, its crossing duty's timers fired by hand. */
async function keeper(o: Opened) {
  const k = o.k;
  const timers: (() => void)[] = [];
  const crossings = createCrossings({
    ...{ readClock: () => readChainTime(k.chain.rpc), pace: async () => 235, setTimer: (run) => timers.push(run) },
    ...{
      now: () => Date.now(),
      alerter: { alert: (kind, key) => (k.alerts.push(`${kind}:${key}`), true) },
      log: k.deps.log,
    },
  });
  /** One run: the duties, then the crossing duty's plan and the timers it armed. */
  const run = async () => {
    const { view, report } = await k.cycle();
    const armed = await crossings.plan(view, k.landing, Date.now());
    for (const fire of timers.splice(0)) fire();
    for (let i = 0; i < 10; i++) await new Promise((done) => setTimeout(done, 5));
    return { armed, report };
  };
  return { k, run };
}

for (const usdc of [false, true])
  describe(`the keeper drives F9 in ${usdc ? "USDC" : "SOL"}`, () => {
    test("a slot's crossing is recorded in the first slot it sees past N, the period wins, the pot closes to the last unit", async () => {
      const o = await opened({ usdc });
      const { w, at } = o;
      const { k, run } = await keeper(o);
      // Before the crossing: nothing is due, nothing is read of the cluster beyond the cycle's own read.
      expect((await run()).armed).toBe(0);
      // The cluster passes N by three slots, inside the second period.
      clockAt(w, { slot: o.slot + 3n, epoch: E0, unix: o.t + 100_000n, start: o.s0 });
      expect((await run()).armed).toBe(1);
      const cake = readCake(w, at.cake);
      expect([cake.recorded & 2, cake.info_at, cake.winners]).toEqual([2, o.t + 100_000n - 3n, 0]);
      // As served from the program's own events: the crossing, its narrow bound, nothing final yet.
      const crossed = await served(k, w, at.pot, "open");
      expect(crossed.view).toMatchObject({ kind: "when", target: { kind: "slot" } });
      expect(crossed.view.crossing).not.toBeNull();
      expect((await run()).report.resolved).toBe(1);
      expect(readCake(w, at.cake).winners).toBe(0b0010);
      expect((await served(k, w, at.pot, "in_review")).winners).toEqual([1]);
      const pot = readPot(w, at.pot);
      clockAt(w, { slot: o.slot + 10n, epoch: E0, unix: (pot.review_ends_at as bigint) + 1n, start: o.s0 });
      for (let i = 0; i < 8 && !gone(w, at.pot); i++) await k.cycle();
      for (const account of o.accounts) expect(gone(w, account)).toBe(true);
      expect(await total(w, o.wallets, o.accounts, o.usdc)).toEqual(o.before);
      expect(k.alerts.filter((a) => a.startsWith("crossing_missed") || a.startsWith("pot_step_spent"))).toEqual([]);
    }, 120_000);

    test("an epoch's start is recorded inside the epoch and its day wins", async () => {
      const o = await opened({ epoch: true, usdc });
      const { w, at } = o;
      const { k, run } = await keeper(o);
      expect((await run()).armed).toBe(0);
      const start = o.t + 1_000n + DAY; // epoch E0 + 1 starts a day and a bit from now, in the second period
      clockAt(w, { slot: (E0 + 1n) * 432_000n + 5n, epoch: E0 + 1n, unix: start + 3n, start });
      expect((await run()).armed).toBe(1);
      expect(readCake(w, at.cake).recorded & 2).toBe(2);
      expect((await served(k, w, at.pot, "open")).view).toMatchObject({ kind: "when", target: { kind: "epoch" } });
      expect((await run()).report.resolved).toBe(1);
      expect(readCake(w, at.cake).winners).toBe(0b0010);
      // To the close (not only the winners): the review window over, every step, every unit back.
      const pot = readPot(w, at.pot);
      clockAt(w, {
        slot: (E0 + 1n) * 432_000n + 10n,
        epoch: E0 + 1n,
        unix: (pot.review_ends_at as bigint) + 1n,
        start,
      });
      for (let i = 0; i < 8 && !gone(w, at.pot); i++) await k.cycle();
      for (const account of o.accounts) expect(gone(w, account)).toBe(true);
      expect(await total(w, o.wallets, o.accounts, o.usdc)).toEqual(o.before);
      expect(k.alerts.filter((a) => a.startsWith("crossing_missed") || a.startsWith("pot_step_spent"))).toEqual([]);
      expect((await served(k, w, at.pot, "closed")).settle_mode).toBe("OneSided"); // the one baker backed the winner alone
    }, 120_000);

    test("a target the cluster never reaches is 'not by the deadline': resolved at the deadline, with no record and no alert", async () => {
      const o = await opened({ usdc });
      const { w, at } = o;
      const { k, run } = await keeper(o);
      const deadline = readPot(w, at.pot).deadline_at as bigint;
      clockAt(w, { slot: S0 + 1_000n, epoch: E0, unix: deadline, start: o.s0 }); // N is 300,000 slots ahead
      expect((await run()).report.resolved).toBe(1);
      const cake = readCake(w, at.cake);
      expect([cake.recorded, cake.winners]).toEqual([0, 0b1000]);
      expect(k.alerts).toEqual([]);
    }, 120_000);
  });
