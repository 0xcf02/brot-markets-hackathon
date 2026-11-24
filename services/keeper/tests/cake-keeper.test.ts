/**
 * Purpose: the keeper's Cake duties and the program agree (Sprint 47, lane qs; QUESTION-FORMATS-SPEC 1.0.3 sections 3.4,
 *          6.3 and 7.10), through the binary in LiteSVM behind the keeper's in-process RPC, each run a `cakeDuties` on a
 *          fresh `readChainView` (kit/cake-keeper.ts): 53 (SOL against ETH) has its baselines recorded after the
 *          opening's minute and its measures after the deadline, each by the keeper's own `cake_record`, then
 *          `cake_resolve` and `resolve_campaign` in one transaction, YES; a baseline published 90 s after its minute is
 *          recorded, marked, and voids `StaleFeed`; with no service key nothing is recorded, the keeper alerts once per
 *          Cake and moment, and past the grace the Cake voids `MissedWindow`; 55 (two devnet pools) has its pools' values
 *          recorded in E0 and E1 once their updates ran, then resolves. Two Cakes due at one moment share one posting
 *          (the fix round, red team M3). The prefilter simulates no open Cake. Pyth's posting is the one stand-in.
 *          A pool at zero supply at E1 is recorded (zero) and resolved like any other: the keeper holds no rule of
 *          its own on it, and the campaign records what the Cake decided, whichever way the program rules (decision
 *          18, reversed by lane qp in Sprint 48: a −100% change that decides; before it, `UnreadableAccount`).
 *          Needs the SBF build (the devnet one).
 * Version: 0.3.0 (Sprint 48: a pool at zero supply; 0.2.0, the fix round: the shared harness, the moment shared by
 *          two Cakes, the alert per Cake and moment)
 * Sprint:  47 (lane qs); 48
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";
import { cakeAgrees, decodeCampaign, fetchRaw, viewCake } from "@brot/sdk/read";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { later, minuteOf, openCake } from "../../../tests/brot/questions-cake-flow";
import {
  addressBytes,
  cakeWorld,
  CakeState,
  Format,
  onGrid,
  Source,
  type CakeAsk,
} from "../../../tests/brot/questions-cake-kit";
import { capturedTotals, clockInEpoch, E, POOL_A, POOL_B, setPool } from "../../../tests/brot/questions-cake-pools";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { expectOk, now, setTime } from "../../../tests/brot/setup";
import type { readChainView } from "../src/chain";
import { worthSimulating } from "../src/prefilter";
import { cakeKeeperOn } from "./kit/cake-keeper";

const E8 = 100_000_000n;
const WEEK = 7n * P.DAY;

const duel = (t0: bigint, shift = 0n): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: onGrid(t0 + WEEK) + shift, // the question grid (lane qp's fix round)
  orderDesc: 0,
});

const prefilterOf = (view: Awaited<ReturnType<typeof readChainView>>, campaign: Address) => {
  const open = view.campaigns.find((c) => c.address === campaign)!;
  return worthSimulating(open.campaign, view.metrics.get(open.campaign.metricAccount) ?? null, view.chain).simulate;
};

describe("the keeper's Cake duties and the program agree", () => {
  test("53: baselines after the opening, measures after the deadline, then the resolution pair: YES", async () => {
    const w = await cakeWorld();
    const ask = duel(now(w.client));
    const o = await openCake(w, ask);
    expectOk(o.sent);
    const second = await openCake(w, duel(now(w.client), 300n));
    expectOk(second.sent);
    const opens = minuteOf(now(w.client));
    const prices = { "pyth-sol-usd-devnet": [100n * E8, 110n * E8], "pyth-eth-usd-devnet": [3_000n * E8, 3_150n * E8] };
    const k = await cakeKeeperOn(w, { prices: prices as never, what: (at) => (at === opens ? 0 : 1) });
    later(w, 10n);
    const first = await k.cycle();
    // The two Cakes share their moment: one posting of two feeds, four records.
    expect(k.asked.map((a) => [a.at, a.feeds.length])).toEqual([[opens, 2]]);
    expect(first.report.recorded).toBe(4);
    expect([readCake(w, o.cake).recorded, readCake(w, second.cake).recorded]).toEqual([0b0101, 0b0101]);
    const quiet = await k.cycle();
    expect([quiet.report.recorded, k.asked.length, prefilterOf(quiet.view, o.campaign)]).toEqual([0, 1, false]);
    setTime(w.client, ask.deadlineAt + 30n);
    expect((await k.cycle()).report.recorded).toBe(2);
    expect(k.asked[1]!.at).toBe(ask.deadlineAt);
    expect((await k.cycle()).report.resolved).toBe(1);
    const cake = readCake(w, o.cake);
    expect([cake.state, cake.winners]).toEqual([CakeState.Resolved, 1]);
    const c = readCampaign(w, o.campaign);
    expect([c.status, c.outcome, c.observed_value]).toEqual([P.Status.InReview, P.Outcome.Yes, 1n]);
  });

  test("a baseline published 90 s after its minute is recorded, marked, and voids StaleFeed (P-1: everything back)", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, duel(now(w.client)));
    const k = await cakeKeeperOn(w, { gap: 90n });
    later(w, 10n);
    expect((await k.cycle()).report.recorded).toBe(2);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCake(w, o.cake).state).toBe(CakeState.Void);
    expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: P.VoidReason.StaleFeed });
  });

  test("no service key: nothing recorded, one alert per Cake and moment, past the grace MissedWindow", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, duel(now(w.client)));
    const opens = minuteOf(now(w.client));
    const k = await cakeKeeperOn(w, { key: false });
    later(w, 10n);
    await k.cycle();
    await k.cycle();
    expect(k.alerts.filter((a) => a.startsWith("cake_feed_unfetchable"))).toEqual([
      `cake_feed_unfetchable:${o.cake}:${opens}`,
    ]);
    expect(readCake(w, o.cake).recorded).toBe(0);
    setTime(w.client, opens + BigInt(readCake(w, o.cake).price_grace_secs) + 120n);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCampaign(w, o.campaign)).toMatchObject({ void_reason: P.VoidReason.MissedWindow });
  });

  test("55: the pools' values recorded in E0 and E1 once updated, then resolved", async () => {
    const w = await cakeWorld();
    const T = now(w.client) - 40_000n;
    const A = capturedTotals(POOL_A);
    const B = capturedTotals(POOL_B);
    clockInEpoch(w, E, 100_000n, T);
    setPool(w, POOL_A, E, A.total, A.supply);
    setPool(w, POOL_B, E, B.total, B.supply);
    const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
    const [first, second] = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
    const subjects = [first, second].map((p, group) => ({ source: Source.StakePoolYield, group, pool: p.at }));
    const ask = {
      format: Format.Duel,
      subjects,
      deadlineAt: onGrid(T + 650_000n),
      epochStart: E + 1n,
      epochEnd: E + 3n,
    };
    const o = await openCake(w, { ...ask, orderDesc: 0 });
    expectOk(o.sent);
    const k = await cakeKeeperOn(w);
    clockInEpoch(w, E + 1n, 10n, T);
    setPool(w, POOL_A, E + 1n, A.total, A.supply);
    setPool(w, POOL_B, E + 1n, B.total, B.supply);
    expect((await k.cycle()).report.recorded).toBe(2);
    clockInEpoch(w, E + 3n, 10n, T);
    const totals = (p: typeof POOL_A) => (p === POOL_A ? A : B);
    setPool(w, first, E + 3n, totals(first).total * 2n, totals(first).supply);
    setPool(w, second, E + 3n, totals(second).total, totals(second).supply);
    expect((await k.cycle()).report.recorded).toBe(2);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCampaign(w, o.campaign).outcome).toBe(P.Outcome.Yes);
  });

  test("a pool at zero supply at E1: recorded and resolved; the campaign records what the Cake decided", async () => {
    const w = await cakeWorld();
    const T = now(w.client) - 40_000n;
    const [A, B] = [capturedTotals(POOL_A), capturedTotals(POOL_B)];
    clockInEpoch(w, E, 100_000n, T);
    setPool(w, POOL_A, E, A.total, A.supply);
    setPool(w, POOL_B, E, B.total, B.supply);
    const aFirst = Buffer.compare(Buffer.from(addressBytes(POOL_A.at)), Buffer.from(addressBytes(POOL_B.at))) < 0;
    const order = aFirst ? [POOL_A, POOL_B] : [POOL_B, POOL_A];
    const subjects = order.map((p, group) => ({ source: Source.StakePoolYield, group, pool: p.at }));
    const ask = {
      format: Format.Duel,
      subjects,
      deadlineAt: onGrid(T + 650_000n),
      epochStart: E + 1n,
      epochEnd: E + 3n,
    };
    const o = await openCake(w, { ...ask, orderDesc: 0 });
    expectOk(o.sent);
    const k = await cakeKeeperOn(w);
    for (const epoch of [E + 1n, E + 3n]) {
      clockInEpoch(w, epoch, 10n, T);
      // Group 0's last holder withdrew every token by E1: a dust total over no supply (lane qp's RT2).
      const [total, supply] = epoch === E + 3n ? [2_282_880n, 0n] : [capturedTotals(order[0]!).total, null];
      setPool(w, order[0]!, epoch, total, supply ?? capturedTotals(order[0]!).supply);
      setPool(w, order[1]!, epoch, capturedTotals(order[1]!).total, capturedTotals(order[1]!).supply);
      expect((await k.cycle()).report.recorded).toBe(2);
    }
    expect((await k.cycle()).report.resolved).toBe(1);
    const cake = viewCake((await fetchRaw(k.chain.rpc, o.cake))!);
    const campaign = decodeCampaign((await fetchRaw(k.chain.rpc, o.campaign))!);
    expect([cake.state === CakeState.Open, cakeAgrees(campaign, cake)]).toEqual([false, true]);
  });
});
