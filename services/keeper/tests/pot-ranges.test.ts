/**
 * Purpose: the keeper alone drives F5's two pots from opening to close (Sprint 50 pass 2, lane qs; QUESTION-FORMATS-SPEC
 *          1.0.5 sections 3.4, 6.5 and 7.2), through the binary in LiteSVM behind the keeper's in-process RPC, in SOL and in
 *          USDC, with the indexer serving each step. Question 71, F5 on a Pyth price (a level): the keeper records no
 *          baseline (the program refuses one), one measure after the deadline, then resolves; the range holding the price
 *          wins, a bound belonging to the range above it. Question 76, F5 on the Clock: the baseline in epoch E and the
 *          measure in E + 1, each with the Clock sysvar as its proof and only inside its epoch (never early, never late),
 *          the joins locked when E + 1 starts, a missed baseline resolved as a missed window. Each pot is closed to the last
 *          unit. Pyth's posting is the one stand-in. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { readCake } from "../../../tests/brot/questions-cake-read";
import { potJoinIx } from "../../../tests/brot/questions-pot-flow";
import { readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectError, send } from "../../../tests/brot/setup";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { noLive } from "../../indexer/tests/fake-chain";
import { holds, toTheClose } from "./kit/pot-life";
import {
  crossEpoch,
  EPOCH_SECS,
  inReview,
  LEVEL_BOUNDS,
  openedClock,
  openedLevel,
  pastDeadline,
  SLOT_MS,
  type ClockLife,
  type Level,
} from "./kit/pot-ranges";

/** The program's rule on the route's names: the winning answer's range holds the measure, its lower bound in and its upper out. */
function expectHolds(pot: Record<string, any>, measure: bigint) {
  const [index] = pot.winners as number[];
  const range = pot.names.answers[index!];
  expect(range.low === null || BigInt(range.low) <= measure).toBe(true);
  expect(range.high === null || measure < BigInt(range.high)).toBe(true);
}

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

async function indexed(l: Level) {
  const store = openStore(":memory:");
  const ingest = createIngest(l.k.chain.rpc, store, { readLive: noLive, cluster: "devnet" });
  for (let i = 0; i < 6; i++) {
    const report = await ingest.refresh();
    if (report.listed === 0 && !report.waiting) break;
  }
  return store;
}

/** The pot closed: every account gone, every unit at a named payee, the winner (answer `winner`) richer, no spent alert. */
async function closed(l: Level, winner: number) {
  const first = await holds(l as never, l.people[winner]!.address);
  const sent = await toTheClose(l as never);
  for (const account of l.accounts) expect(gone(l.w, account)).toBe(true);
  expect(await total(l.w, l.wallets, l.accounts, l.usdc)).toEqual(l.before);
  expect((await holds(l as never, l.people[winner]!.address)) > first).toBe(true);
  expect(sent.landed).toBeGreaterThan(8);
  expect(l.k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
  expect(l.k.logs.filter((e) => e.event === "pot-error" || e.event === "cake-clock-record")).toEqual([]);
}

describe("question 71: F5 on a price, a level with no baseline", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: no baseline, one measure after the deadline, the range holding the price wins, closed to the last unit`, async () => {
      // 120 exactly: a range includes its lower bound, so the third answer (120 to 240) wins and not the second.
      const l = await openedLevel(usdc, LEVEL_BOUNDS[1]!);
      const { w, at, k } = l;
      expect((await k.cycle()).report.recorded).toBe(0); // before the deadline: nothing is due, no baseline is ever sent
      expect(readCake(w, at.cake).recorded).toBe(0);
      pastDeadline(l);
      expect((await k.cycle()).report.recorded).toBe(1);
      expect(readCake(w, at.cake)).toMatchObject({ recorded: 0b10, winners: 0 });
      expect(readCake(w, at.cake).records[0]).toMatchObject({ baseline: 0n, measure: LEVEL_BOUNDS[1] });
      expect((await k.cycle()).report.resolved).toBe(1);
      expect(inReview(l)).toBe(true);
      expect(readCake(w, at.cake).winners).toBe(0b100);
      expect(k.logs.filter((e) => e.event === "cake-error")).toEqual([]);

      let store = await indexed(l);
      let pot = await get(store, `/api/v1/pots/${at.pot}`);
      expect(pot).toMatchObject({ phase: "in_review", complete: true, winners: [2], result: { state: "Resolved" } });
      expect(pot.names).toMatchObject({ format: "Ranges", answer_count: 4, unit: "price", exponent: -8 });
      expect(pot.records[0].baseline).toBeNull(); // a level has no baseline, and the route does not invent one
      expect(pot.names.answers[2]).toMatchObject({
        kind: "range",
        low: String(LEVEL_BOUNDS[1]),
        high: String(LEVEL_BOUNDS[2]),
      });

      expectHolds(pot, LEVEL_BOUNDS[1]!);
      await closed(l, 2);
      store = await indexed(l);
      pot = await get(store, `/api/v1/pots/${at.pot}`);
      expect(pot).toMatchObject({ phase: "closed", complete: true, winners: [2] });
    }, 180_000);
  }

  test("one unit under a bound the range below wins: each side of 120 is its own answer", async () => {
    const l = await openedLevel(false, LEVEL_BOUNDS[1]! - 1n);
    pastDeadline(l);
    await l.k.cycle();
    await l.k.cycle();
    expect(readCake(l.w, l.at.cake).winners).toBe(0b010);
    expectHolds(await get(await indexed(l), `/api/v1/pots/${l.at.pot}`), LEVEL_BOUNDS[1]! - 1n);
  }, 120_000);
});

describe("question 76: F5 on the Clock, epoch E to E + 1", () => {
  const record = async (l: ClockLife) => (await l.k.cycle()).report.recorded;

  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: the baseline in E, the measure in E + 1, joins locked at E + 1, closed to the last unit`, async () => {
      const l = await openedClock(usdc);
      const { w, at, s0 } = l;
      expect(await record(l)).toBe(0); // epoch E0: the baseline's epoch is E0 + 1, nothing is due
      expect(readCake(w, at.cake).recorded).toBe(0);
      const s1 = s0 + EPOCH_SECS;
      crossEpoch(w, 1n, s1);
      expect(await record(l)).toBe(1);
      expect(readCake(w, at.cake)).toMatchObject({ recorded: 0b01 });
      expect(await record(l)).toBe(0); // recorded once: the keeper does not try again
      // 450 ms a slot, inside the second range (400 to 500): E + 1 starts, and the joins lock.
      crossEpoch(w, 2n, s1 + (450n * SLOT_MS) / 1_000n);
      await expectLocked(l);
      expect(await record(l)).toBe(1);
      expect(readCake(w, at.cake)).toMatchObject({ recorded: 0b11 });
      expect(readCake(w, at.cake).records[0].measure).toBe(450n);
      expect((await l.k.cycle()).report.resolved).toBe(1);
      expect(readCake(w, at.cake)).toMatchObject({ winners: 0b0010 });

      const store = await indexed(l);
      const pot = await get(store, `/api/v1/pots/${at.pot}`);
      expect(pot).toMatchObject({ phase: "in_review", complete: true, winners: [1] });
      expectHolds(pot, 450n);
      expect(pot.names).toMatchObject({ unit: "ms", exponent: null });
      expect(pot.names.answers[1]).toMatchObject({ kind: "range", low: "400", high: "500" });
      expect(pot.records[0].baseline.final && pot.records[0].measure.final).toBe(true);

      await closed(l, 1);
      expect(gone(w, at.pot)).toBe(true);
    }, 180_000);
  }

  test("a baseline nobody recorded in E is a missed window: the pot is resolved void and refunded", async () => {
    const l = await openedClock(false);
    const { w, at, s0 } = l;
    // E + 1 passes without a cycle: the baseline's epoch is over, the measure's begins.
    crossEpoch(w, 2n, s0 + 2n * EPOCH_SECS);
    const run = (await l.k.cycle()).report;
    expect([run.recorded, run.resolved]).toEqual([0, 1]); // no record is tried late: the program decides the missed window
    expect(readPot(w, at.pot)).toMatchObject({ status: Status.InReview, void_reason: 1 });
  }, 120_000);

  test("a dry run sends no Clock record", async () => {
    const l = await openedClock(false);
    l.k.landing.dryRun = true;
    crossEpoch(l.w, 1n, l.s0 + EPOCH_SECS);
    expect(await record(l)).toBe(0);
    expect(readCake(l.w, l.at.cake).recorded).toBe(0);
    expect(l.k.logs.filter((e) => e.event === "cake-error")).toEqual([]);
  }, 120_000);
});

async function expectLocked(l: ClockLife) {
  const late = l.people[0]!;
  expectError(await send(l.w, [await potJoinIx(l.w, late, l.at, 3, l.unit)]), "PotLocked");
}
