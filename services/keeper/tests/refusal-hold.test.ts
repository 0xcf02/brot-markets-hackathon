/**
 * Purpose: the refusal hold (src/refusal-hold.ts):
 *          - on its own: the waits double up to the cap, and a change of state or reason, or another outcome, clears
 *            them; a ProofStale from an account ahead of the clock is not held;
 *          - in the keeper's cycle, on the program's binary: a price campaign whose sponsored account touched but went
 *            stale is refused `ProofStale` twice (the first refusal holds nothing), then not simulated again while
 *            nothing changes. A fresh write to the account is simulated, and resolved, at the next cycle. The
 *            window's close is offered at once.
 * Version: 0.2.0 (the first refusal holds nothing, the slack: review of PR #181; 0.1.0, round 2)
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, round 2, 2026-11-20). The cycle tests need
 *          target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { readPriceUpdate, type Campaign, type ChainTime, type FetchedAccount } from "@brot/sdk/read";

import { BTC_PRICE, openedCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { now, setPriceAccount } from "../../../tests/brot/setup";
import { runCycle } from "../src/cycle";
import { REFUSAL_CAP_MS, REFUSAL_SLACK_MS, RefusalHold, holdState, holdable } from "../src/refusal-hold";
import { keeperContext, keeperWorld, readCampaignOf, setClockTo, touchBtc, type KeeperWorld } from "./kit/settle-world";

describe("the refusal hold's waits", () => {
  test("none at first, then 30 s doubled while nothing changes, up to the cap, each ending 5 s early", () => {
    const hold = new RefusalHold();
    let t = 0;
    const waits: number[] = [];
    for (let i = 0; i < 9; i++) {
      hold.record("c", "s1", "ProofStale", true, t);
      let wait = 0;
      while (!hold.ready("c", "s1", t + wait)) wait += 1_000;
      waits.push(wait);
      t += wait;
    }
    const doubled = [30_000, 60_000, 120_000, 240_000, 480_000, REFUSAL_CAP_MS, REFUSAL_CAP_MS, REFUSAL_CAP_MS];
    // The first refusal of a state may come from a node that has not seen the write yet: simulated at the next cycle.
    expect(waits).toEqual([0, ...doubled.map((ms) => ms - REFUSAL_SLACK_MS)]);
    expect(hold.ready("c", "s2", t)).toBe(true); // new bytes, a new eventSeq: simulated at once
    hold.record("c", "s1", "ProofDoesNotTouch", true, t); // another reason: nothing held the first time
    expect(hold.ready("c", "s1", t)).toBe(true);
    hold.record("c", "s1", "ProofDoesNotTouch", true, t); // the same reason again: 30 s
    expect(hold.ready("c", "s1", t + 30_000 - REFUSAL_SLACK_MS - 1)).toBe(false);
    expect(hold.ready("c", "s1", t + 30_000 - REFUSAL_SLACK_MS)).toBe(true);
    hold.record("c", "s1", null, false, t); // not refused, or not stable: nothing held
    expect(hold.ready("c", "s1", t)).toBe(true);
    hold.record("c", null, "ProofStale", true, t); // no state (window closed, not a price-touch campaign)
    expect(hold.ready("c", null, t)).toBe(true);
    expect(hold.waiting(t)).toBe(0);
  });

  test("closed campaigns are forgotten", () => {
    const hold = new RefusalHold();
    for (const c of ["a", "a", "b", "b"]) hold.record(c, "s", "ProofStale", true, 0);
    hold.keepOnly(new Set(["b"]));
    expect(hold.waiting(1)).toBe(1);
    expect(hold.ready("a", "s", 1)).toBe(true);
  });
});

/** The campaign, its sponsored account and the chain's time, as the cycle reads them. */
function viewOf(kw: KeeperWorld, at: string): { campaign: Campaign; metric: FetchedAccount; chain: ChainTime } {
  const campaign = readCampaignOf(kw, at as never);
  const account = kw.client.svm.getAccount(campaign.metricAccount);
  if (!account.exists) throw new Error("no sponsored account");
  const clock = kw.client.svm.getClock();
  return {
    campaign,
    metric: { address: campaign.metricAccount, owner: account.programAddress, data: account.data },
    chain: { slot: clock.slot, epoch: clock.epoch, unixTimestamp: clock.unixTimestamp },
  };
}

/** The default BTC campaign's target crossed, published `age` s before the clock (after the opening). */
function staleTouch(kw: KeeperWorld, age: bigint) {
  setClockTo(kw, now(kw.client) + age + 30n);
  setPriceAccount(kw.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", {
    price: (BTC_PRICE * 11n * 101n) / (10n * 100n),
    conf: 0n,
    publishTime: now(kw.client) - age,
    postedSlot: kw.client.svm.getClock().slot,
  });
}

const simulations = (kw: KeeperWorld, from: number) =>
  kw.chain.calls.slice(from).filter((m) => m === "simulateTransaction").length;

describe("the refusal hold in the keeper's cycle", () => {
  test("a stale touch is refused twice, then held; a fresh write resolves at the next cycle", async () => {
    const kw = await keeperWorld();
    const { campaign } = await openedCampaign(kw, kw.creator);
    staleTouch(kw, 90n);
    const ctx = { ...keeperContext(kw), refusals: new RefusalHold() };
    // The first refusal holds nothing (its simulation may have seen an older write); the second one waits.
    for (let i = 0; i < 2; i++) expect((await runCycle(ctx, false)).counts.refused).toBe(1);
    const v = viewOf(kw, campaign);
    expect(holdable("ProofStale", v.campaign, v.metric, v.chain)).toBe(true);
    const from = kw.chain.calls.length;
    for (let i = 0; i < 3; i++) {
      const held = await runCycle(ctx, false);
      expect(held).toMatchObject({ held: 1, counts: { refused: 0, resolved: 0 } });
    }
    expect(simulations(kw, from)).toBe(0);
    touchBtc(kw); // a new write: new bytes
    const fresh = await runCycle(ctx, false);
    expect(fresh).toMatchObject({ held: 0, counts: { resolved: 1 } });
  });

  test("without the hold, the same stale touch is simulated every cycle, as before", async () => {
    const kw = await keeperWorld();
    await openedCampaign(kw, kw.creator);
    staleTouch(kw, 90n);
    const ctx = keeperContext(kw);
    await runCycle(ctx, false);
    const from = kw.chain.calls.length;
    for (let i = 0; i < 3; i++) expect((await runCycle(ctx, false)).counts.refused).toBe(1);
    expect(simulations(kw, from)).toBe(3);
  });

  test("past the window, a held campaign is offered at once (the NO or the void is not delayed)", async () => {
    const kw = await keeperWorld();
    const { campaign } = await openedCampaign(kw, kw.creator);
    staleTouch(kw, 90n);
    const ctx = { ...keeperContext(kw), refusals: new RefusalHold() };
    for (let i = 0; i < 2; i++) expect((await runCycle(ctx, false)).counts.refused).toBe(1);
    expect((await runCycle(ctx, false)).held).toBe(1);
    setClockTo(kw, readCampaignOf(kw, campaign as never).deadlineAt + 61n);
    expect(
      holdState(viewOf(kw, campaign).campaign, viewOf(kw, campaign).metric, viewOf(kw, campaign).chain),
    ).toBeNull();
    const closed = await runCycle(ctx, false);
    expect(closed).toMatchObject({ held: 0, counts: { resolved: 1 } });
  });

  test("a ProofStale from an account published more than 60 s ahead of the clock is never held", async () => {
    const kw = await keeperWorld();
    const { campaign } = await openedCampaign(kw, kw.creator);
    const v = viewOf(kw, campaign);
    const ahead = new Uint8Array(v.metric.data);
    const reading = readPriceUpdate(v.metric.owner, ahead, Uint8Array.from(v.campaign.feedId));
    // publish_time is the i64 at offset 93 of a PriceUpdateV2 (after the feed id, price, conf and exponent).
    new DataView(ahead.buffer).setBigInt64(93, v.chain.unixTimestamp + 61n, true);
    expect(readPriceUpdate(v.metric.owner, ahead, Uint8Array.from(v.campaign.feedId)).publishTime).not.toBe(
      reading.publishTime,
    );
    expect(holdable("ProofStale", v.campaign, { ...v.metric, data: ahead }, v.chain)).toBe(false);
    expect(holdable("ProofStale", v.campaign, v.metric, v.chain)).toBe(true);
    expect(holdable("NotResolvableYet", v.campaign, v.metric, v.chain)).toBe(false);
  });
});
