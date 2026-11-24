/**
 * Purpose: question 55 on kind 19 (QUESTION-FORMATS-SPEC 1.0.3 sections 3.2, 3.4 and 6.3), two devnet stake pools'
 *          yield, through the binary in LiteSVM, in SOL and in USDC, on the pools' captured devnet bytes: E0 the first
 *          epoch after the opening, E1 two later (three epoch turns); the baselines read in E0 and the measures in E1,
 *          once each pool's update of that epoch has run; joins locked from E1 − 1's start by the Clock alone; then
 *          resolution, settlement to the close and the Cake's release. Also F2 on one pool's yield, F2 on a basket of
 *          sizes (R2), and the births and records the rules refuse. The fix round's bounds and locks:
 *          ./questions-cake-bounds.test.ts, ./questions-cake-locks.test.ts. Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "kind 19 stake pools"`.
 * Version: 0.1.1 (Sprint 47's fix round: deadlines on the grid; a record after the result is CakeNotOpen)
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { cakeRecordIx, cakeReleaseIx, cakeResolveIx, laterSlot, openCake } from "./questions-cake-flow";
import { addressBytes, CakeState, cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { capturedTotals, clockInEpoch, E, POOL_A, POOL_B, setPool, startOf } from "./questions-cake-pools";
import { readCake } from "./questions-cake-read";
import { bake, settleAll } from "./questions-clock-settle";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";

const A = capturedTotals(POOL_A);
const B = capturedTotals(POOL_B);
/** azFV… before TT3B… by their bytes: the duel's group 0 is the lower address. */
const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;

/** A world at slot 100,000 of epoch E, both pools last updated in E, and the ask of 55: "A yields more than B". */
async function start(o: { usdc?: boolean; e1?: bigint; format?: number } = {}) {
  const w = await cakeWorld();
  const T = now(w.client) - 40_000n;
  clockInEpoch(w, E, 100_000n, T);
  setPool(w, POOL_A, E, A.total, A.supply);
  setPool(w, POOL_B, E, B.total, B.supply);
  const [first, second] = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
  const ask: CakeAsk = {
    format: o.format ?? Format.Duel,
    subjects: [
      { source: Source.StakePoolYield, group: 0, pool: first.at },
      { source: Source.StakePoolYield, group: 1, pool: second.at },
    ],
    deadlineAt: onGrid(T + 650_000n),
    epochStart: E + 1n,
    epochEnd: o.e1 ?? E + 3n,
    usdc: o.usdc,
    orderDesc: aFirst ? 0 : 1,
  };
  return { w, T, ask, order: [first, second] as const };
}

/** Both pools updated in `epoch`, A's total grown by `aBps` and B's by `bBps` over their captured supplies. */
function grow(w: Parameters<typeof setPool>[0], epoch: bigint, aBps: bigint, bBps: bigint) {
  setPool(w, POOL_A, epoch, A.total + (A.total * aBps) / 10_000n, A.supply);
  setPool(w, POOL_B, epoch, B.total + (B.total * bBps) / 10_000n, B.supply);
}

describe("kind 19 stake pools (question 55)", () => {
  for (const usdc of [false, true]) {
    test(`55, A's yield above B's, ${usdc ? "USDC" : "SOL"}: opens, locks at E1 − 1, resolves YES, settles`, async () => {
      const { w, T, ask, order } = await start({ usdc });
      const o = await openCake(w, ask);
      expectOk(o.sent);
      const cake0 = readCake(w, o.cake);
      expect(cake0.flags & 4).toBe(4); // the manipulable sentence, by rule
      const { bakers, stake, spent } = await bake(w, o.campaign, usdc);
      clockInEpoch(w, E + 1n, 10n, T);
      grow(w, E + 1n, 0n, 0n);
      const pools = order.map((p) => p.at);
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, pools)]));
      // E1 − 1's start: the rate E1 reads is on-chain, so joins lock by the Clock alone.
      clockInEpoch(w, E + 2n, 10n, T);
      const late = await fundedWallet(w);
      if (!usdc) expectError(await join(w, late, o.campaign, { side: P.Side.Yes, amount: P.SOL }), "OutcomeKnowable");
      clockInEpoch(w, E + 3n, 10n, T);
      grow(w, E + 3n, 20n, 5n);
      expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, pools)]));
      expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
      expect(readCake(w, o.cake).winners).toBe(1);
      expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
      expect(readCampaign(w, o.campaign).outcome).toBe(P.Outcome.Yes);
      const settled = await settleAll(w, o.campaign, bakers);
      expect(settled.gone).toBe(true);
      expect(settled.paid[1]).toBe(spent[1]! - stake);
      laterSlot(w);
      expectOk(await send(w, [cakeReleaseIx(o.cake, o.campaign, w.creator.address)]));
    });
  }

  test("F2 on A's yield over a line of 15 bps: a 20 bps rise is YES; a basket of both sizes grows above its line", async () => {
    const one = await start({ format: Format.OverUnder });
    const yieldAsk: CakeAsk = { ...one.ask, subjects: [{ source: Source.StakePoolYield, pool: POOL_A.at }], line: 15n };
    yieldAsk.orderDesc = 0;
    const o = await openCake(one.w, yieldAsk);
    expectOk(o.sent);
    clockInEpoch(one.w, E + 1n, 10n, one.T);
    grow(one.w, E + 1n, 0n, 0n);
    expectOk(await send(one.w, [cakeRecordIx(o.cake, o.campaign, 0, 0b1, [POOL_A.at])]));
    clockInEpoch(one.w, E + 3n, 10n, one.T);
    grow(one.w, E + 3n, 20n, 0n);
    expectOk(await send(one.w, [cakeRecordIx(o.cake, o.campaign, 1, 0b1, [POOL_A.at])]));
    expectOk(await send(one.w, [cakeResolveIx(o.cake, o.campaign)]));
    expect(readCake(one.w, o.cake).winners).toBe(1);

    const two = await start({ format: Format.OverUnder });
    const sizes = two.order.map((p) => ({ source: Source.StakePoolSize, pool: p.at }));
    const growth = (A.total * 20n) / 10_000n + (B.total * 5n) / 10_000n;
    const basket: CakeAsk = { ...two.ask, subjects: sizes, line: growth + 1n, orderDesc: 0 };
    const b = await openCake(two.w, basket);
    expectOk(b.sent);
    clockInEpoch(two.w, E + 1n, 10n, two.T);
    grow(two.w, E + 1n, 0n, 0n);
    const pools = two.order.map((p) => p.at);
    expectOk(await send(two.w, [cakeRecordIx(b.cake, b.campaign, 0, 0b11, pools)]));
    clockInEpoch(two.w, E + 3n, 10n, two.T);
    grow(two.w, E + 3n, 20n, 5n);
    expectOk(await send(two.w, [cakeRecordIx(b.cake, b.campaign, 1, 0b11, pools)]));
    expectOk(await send(two.w, [cakeResolveIx(b.cake, b.campaign)]));
    // One lamport short of the line: NO.
    expect(readCake(two.w, b.cake).winners).toBe(2);
  });

  test("births refused: fewer than three turns, E0 not the next epoch, a pool not updated in its last two epochs", async () => {
    const few = await start({ e1: E + 2n });
    expectError((await openCake(few.w, few.ask)).sent, "TooFewEpochTurns");
    const next = await start();
    expectError(
      (await openCake(next.w, { ...next.ask, epochStart: E + 2n, epochEnd: E + 4n })).sent,
      "WindowOutOfRange",
    );
    const stale = await start();
    setPool(stale.w, POOL_A, E - 2n, A.total, A.supply);
    expectError((await openCake(stale.w, stale.ask)).sent, "StakePoolNotUpdated");
    const last = await start();
    expectError(
      (await openCake(last.w, { ...last.ask, deadlineAt: onGrid(startOf(E + 4n, last.T)) + 300n })).sent,
      "WindowOutOfRange",
    );
  });

  test("records: out of their epoch, before the pool's update, another pool, twice; resolving waits", async () => {
    const { w, T, ask, order } = await start();
    const o = await openCake(w, ask);
    expectOk(o.sent);
    const pools = order.map((p) => p.at);
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, pools)]), "RecordOutOfWindow");
    clockInEpoch(w, E + 1n, 10n, T);
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, pools)]), "RecordOutOfWindow");
    grow(w, E + 1n, 0n, 0n);
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, [pools[1]!, pools[0]!])]), "SubjectMismatch");
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, pools)]), "RecordOutOfWindow");
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b01, [pools[0]!])]));
    expectError(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b01, [pools[0]!])]), "RecordAlreadyMade");
    expectError(await send(w, [cakeResolveIx(o.cake, o.campaign)]), "NotResolvableYet");
  });

  test("a baseline missed in E0 voids MissedWindow once E0 is over, a house failure: everything back", async () => {
    const { w, T, ask } = await start();
    const o = await openCake(w, ask);
    expectOk(o.sent);
    const { bakers, spent } = await bake(w, o.campaign, false);
    clockInEpoch(w, E + 2n, 10n, T);
    expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
    const cake = readCake(w, o.cake);
    expect([cake.state, cake.void_reason]).toEqual([CakeState.Void, P.VoidReason.MissedWindow]);
    expectError(await send(w, [cakeResolveIx(o.cake, o.campaign)]), "CakeNotOpen");
    // Its records stop with its result (I24): a record now is CakeNotOpen.
    expectError(
      await send(w, [
        cakeRecordIx(
          o.cake,
          o.campaign,
          0,
          0b11,
          ask.subjects.map((s) => s.pool!),
        ),
      ]),
      "CakeNotOpen",
    );
    expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
    const c = readCampaign(w, o.campaign);
    expect([c.outcome, c.void_reason]).toEqual([P.Outcome.Void, P.VoidReason.MissedWindow]);
    const settled = await settleAll(w, o.campaign, bakers);
    expect(settled.paid).toEqual(spent);
    expect(settled.toOpener).toBe((c.prize_lamports as bigint) + (c.opening_fee_lamports as bigint));
  });
});
