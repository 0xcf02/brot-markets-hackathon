/**
 * Purpose: the keeper's Cake duties and the program agree (Sprint 47, lane qs; QUESTION-FORMATS-SPEC 1.0.3 sections 3.4,
 *          6.3 and 7.10), through the binary in LiteSVM behind the keeper's in-process RPC, each cycle a `cakeDuties`
 *          on a fresh `readChainView`: 53 (SOL against ETH) has its baselines recorded after the opening's minute and its
 *          measures after the deadline, each by the keeper's own `cake_record`, then `cake_resolve` and
 *          `resolve_campaign` in one transaction, YES; a baseline published 90 s after its minute is recorded, marked,
 *          and voids `StaleFeed`; with no service key nothing is recorded, the keeper alerts once, and past the
 *          grace the Cake voids `MissedWindow`; 55 (two devnet pools) has its pools' values recorded in E0 and E1 once
 *          their updates ran, then resolves. The prefilter simulates no open Cake. Pyth's posting is the one stand-in
 *          (no receiver or Wormhole binary here: tests/pyth-post.test.ts holds it to a devnet poster's bytes): a price
 *          update written at a new address, as anyone can post one. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { later, minuteOf, openCake } from "../../../tests/brot/questions-cake-flow";
import {
  addressBytes,
  cakeWorld,
  CakeState,
  Format,
  Source,
  type CakeAsk,
} from "../../../tests/brot/questions-cake-kit";
import { capturedTotals, clockInEpoch, E, POOL_A, POOL_B, setPool } from "../../../tests/brot/questions-cake-pools";
import { readCake } from "../../../tests/brot/questions-cake-read";
import { expectOk, fundedWallet, now, setTime, type World } from "../../../tests/brot/setup";
import { cakeDuties, type CakeDutyDeps } from "../src/cake-duty";
import { createCakeMemory } from "../src/cake-memory";
import { readChainView } from "../src/chain";
import type { LandingContext } from "../src/landing";
import { worthSimulating } from "../src/prefilter";
import { standInRecorder } from "./kit/cake-standin";
import { chainRpc } from "./kit/litesvm-rpc";

const E8 = 100_000_000n;
const WEEK = 7n * P.DAY;

/** The keeper on `w`: its landing, its duties (the stand-in posts `price(fixture, what)` `gap` seconds after T). */
async function keeperOn(w: World, o: { gap?: bigint; prices?: Record<string, [bigint, bigint]>; key?: boolean } = {}) {
  const payer = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  const landing: LandingContext = {
    ...{ rpc: chain.rpc, payer, fees: { floor: 0n, ceiling: 1_000_000n, maxLamports: 1_000_000n }, batchMax: 10 },
    ...{ timing: { rebroadcastMs: 0, maxWaitMs: 5_000 }, dryRun: false },
  };
  const alerts: string[] = [];
  const { recordPrices, asked } = standInRecorder(w, o);
  const deps: CakeDutyDeps = {
    memory: createCakeMemory(),
    alerter: { alert: (kind, key) => alerts.push(`${kind}:${key}`) > 0 },
    price: o.key === false ? null : ({} as NonNullable<CakeDutyDeps["price"]>),
    log: () => {},
    recordPrices,
  };
  let ms = 1_000_000;
  /** One cycle's Cake duties (the machine clock moved past every back-off), and the view it ran on. */
  const cycle = async () => {
    ms += 3_600_000;
    const view = await readChainView(chain.rpc, payer.address);
    return { report: await cakeDuties({ ...deps, nowMs: () => ms }, landing, view), view };
  };
  return { cycle, asked, alerts };
}

const duel = (t0: bigint): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: t0 + WEEK,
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
    const opens = minuteOf(now(w.client));
    const prices = { "pyth-sol-usd-devnet": [100n * E8, 110n * E8], "pyth-eth-usd-devnet": [3_000n * E8, 3_150n * E8] };
    const k = await keeperOn(w, { prices: prices as never });
    later(w, 10n);
    const first = await k.cycle();
    expect(k.asked).toEqual([{ at: opens, subjects: [0, 1] }]);
    expect(first.report.recorded).toBe(2);
    expect(readCake(w, o.cake).recorded).toBe(0b0101);
    const quiet = await k.cycle();
    expect([quiet.report.recorded, k.asked.length, prefilterOf(quiet.view, o.campaign)]).toEqual([0, 1, false]);
    setTime(w.client, ask.deadlineAt + 30n);
    expect((await k.cycle()).report.recorded).toBe(2);
    expect(k.asked[1]).toEqual({ at: ask.deadlineAt, subjects: [0, 1] });
    expect((await k.cycle()).report.resolved).toBe(1);
    const cake = readCake(w, o.cake);
    expect([cake.state, cake.winners]).toEqual([CakeState.Resolved, 1]);
    const c = readCampaign(w, o.campaign);
    expect([c.status, c.outcome, c.observed_value]).toEqual([P.Status.InReview, P.Outcome.Yes, 1n]);
  });

  test("a baseline published 90 s after its minute is recorded, marked, and voids StaleFeed (P-1: everything back)", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, duel(now(w.client)));
    const k = await keeperOn(w, { gap: 90n });
    later(w, 10n);
    expect((await k.cycle()).report.recorded).toBe(2);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCake(w, o.cake).state).toBe(CakeState.Void);
    expect(readCampaign(w, o.campaign)).toMatchObject({ outcome: P.Outcome.Void, void_reason: P.VoidReason.StaleFeed });
  });

  test("no service key: nothing recorded, one alert, and past the grace the Cake voids MissedWindow", async () => {
    const w = await cakeWorld();
    const o = await openCake(w, duel(now(w.client)));
    const opens = minuteOf(now(w.client));
    const k = await keeperOn(w, { key: false });
    later(w, 10n);
    await k.cycle();
    await k.cycle();
    expect(k.alerts.filter((a) => a.startsWith("cake_feed_unfetchable")).length).toBe(1);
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
    const ask = { format: Format.Duel, subjects, deadlineAt: T + 650_000n, epochStart: E + 1n, epochEnd: E + 3n };
    const o = await openCake(w, { ...ask, orderDesc: 0 });
    expectOk(o.sent);
    const k = await keeperOn(w);
    clockInEpoch(w, E + 1n, 10n, T);
    setPool(w, POOL_A, E + 1n, A.total, A.supply);
    setPool(w, POOL_B, E + 1n, B.total, B.supply);
    expect((await k.cycle()).report.recorded).toBe(2);
    clockInEpoch(w, E + 3n, 10n, T);
    setPool(w, first, E + 3n, (first === POOL_A ? A : B).total * 2n, (first === POOL_A ? A : B).supply);
    setPool(w, second, E + 3n, (second === POOL_A ? A : B).total, (second === POOL_A ? A : B).supply);
    expect((await k.cycle()).report.recorded).toBe(2);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readCampaign(w, o.campaign).outcome).toBe(P.Outcome.Yes);
  });
});
