/**
 * Purpose: the link's life and the counted volume (Sprint 32; spec 1.0 §9.4; bd/delivery.ts, bd/links.ts,
 *          statements/joins.ts), no cluster: a long campaign's month is a delivery with 20 new wallets and US$2,000 of
 *          entries, a miss with 19 wallets or a micro-dollar less, and held while only an unpriced join could make it one;
 *          a wallet seen on the creator's campaigns before the month is not new; and the volume leaves out the creator's
 *          own joins, the BD's wallet, seeder and voucher-funded joins and a team key's, while counting the rest; a wallet
 *          the BD names later leaves out only its joins from that time (the review); an opening without a block time
 *          holds only a month it may fall in, by the known times around it, never an earlier, decided one (the second
 *          review).
 * Version: 0.2.0 (the second review: an untimed opening; 0.1.0, the exclusions carry their effective time)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { creatorView, deliveryOf } from "../src/bd/delivery";
import { PRICES } from "../src/domains";
import { paramsFromConfig } from "../src/prices/valuation";
import { campaignsOf } from "../src/statements/campaigns";
import { countedOf, joinsByOpening } from "../src/statements/joins";
import { openDomain } from "../src/store";
import { opened } from "../../indexer/tests/fake-chain";
import { addr, APR, Chain, configWith, DAY, FEB, MAR, SOL, USD, type JoinSpec } from "./statement-kit";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const CREATOR = addr(10);
const prices = openDomain(":memory:", PRICES);

/** A campaign opened in February whose joins in March come from `wallets` new wallets worth `usd` in all. */
async function longCampaign(wallets: number, usd: bigint, more: { unpriced?: boolean; seenBefore?: boolean } = {}) {
  const chain = new Chain();
  chain.add(FEB, [configWith()]);
  const joins: JoinSpec[] = [{ baker: addr(500), side: 0, amount: SOL, t: FEB + DAY + 10, usd: 100n * USD }];
  if (more.seenBefore) joins.push({ baker: addr(300), side: 0, amount: SOL, t: FEB + DAY + 20, usd: 0n });
  for (let i = 0; i < wallets; i += 1) {
    const share = i === 0 ? usd - (usd / BigInt(wallets)) * BigInt(wallets - 1) : usd / BigInt(wallets);
    const unpriced = more.unpriced === true && i === 1;
    joins.push({
      baker: addr(300 + i),
      side: 1,
      amount: SOL,
      t: MAR + DAY + i,
      usd: unpriced ? 0n : share,
      flags: unpriced ? 8 : 0,
    });
  }
  chain.campaign({ address: addr(1), creator: CREATOR, openedAt: FEB + DAY, joins, finalizedAt: APR + 2 * DAY });
  const indexer = await chain.indexer();
  return creatorView(CREATOR, campaignsOf(indexer), joinsByOpening(indexer));
}

const march = (view: Awaited<ReturnType<typeof longCampaign>>) =>
  deliveryOf(view, "2027-03", MAR, new Map(), prices, PARAMS);

describe("a delivery and the counted volume", () => {
  test("a long campaign: 20 new wallets and US$2,000 deliver; 19 wallets or a micro-dollar less miss", async () => {
    expect(march(await longCampaign(20, 2_000n * USD))).toEqual({ state: "delivered" });
    expect(march(await longCampaign(19, 2_000n * USD))).toEqual({ state: "missed" });
    expect(march(await longCampaign(20, 2_000n * USD - 1n))).toEqual({ state: "missed" });
    expect(march(await longCampaign(20, 2_000n * USD, { seenBefore: true }))).toEqual({ state: "missed" });
    const view = await longCampaign(20, 2_000n * USD);
    expect(deliveryOf(view, "2027-02", FEB, new Map(), prices, PARAMS)).toEqual({ state: "delivered" }); // the opening
  });

  test("held while only an unpriced join could make the month a delivery", async () => {
    expect(march(await longCampaign(20, 2_000n * USD, { unpriced: true }))).toMatchObject({
      state: "held",
      reason: expect.stringContaining("unpriced join"),
    });
  });

  test("an opening without a block time holds only a month it may fall in, never an earlier one", async () => {
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    chain.add(MAR + DAY, [configWith()]); // a known time in March, before the opening
    chain.add(MAR + 2 * DAY, [opened(addr(3), { creator: CREATOR, id: 9n, origin: 0, tier: 1 })], { untimed: true });
    chain.add(MAR + 3 * DAY, [configWith()]); // a known time after it
    const indexer = await chain.indexer();
    const view = creatorView(CREATOR, campaignsOf(indexer), joinsByOpening(indexer));
    const month = (m: string, from: number) => deliveryOf(view, m, from, new Map(), prices, PARAMS);
    expect(month("2027-02", FEB)).toEqual({ state: "missed" }); // after February: it never holds it
    expect(month("2027-03", MAR)).toMatchObject({ state: "held", reason: expect.stringContaining("no block time") });
    expect(month("2027-04", APR)).toEqual({ state: "missed" }); // before April: a long campaign, with no joins
  });

  test("the volume leaves out the creator, the BD's wallet, seeders, vouchers and team keys", async () => {
    const [TEAM, BD_WALLET] = [addr(20), addr(21)];
    const chain = new Chain();
    chain.add(FEB, [configWith(120, 50, [TEAM])]);
    const t = FEB + DAY;
    const counted: JoinSpec[] = [
      { baker: addr(30), side: 0, amount: SOL, t: t + 1, usd: 150n * USD },
      { baker: addr(31), side: 1, amount: SOL, t: t + 2, usd: 150n * USD },
    ];
    const left: JoinSpec[] = [
      { baker: CREATOR, side: 0, amount: SOL, t: t + 3, usd: 1n * USD },
      { baker: BD_WALLET, side: 1, amount: SOL, t: t + 4, usd: 2n * USD },
      { baker: addr(32), side: 0, amount: SOL, t: t + 5, usd: 4n * USD, flags: 2 },
      { baker: addr(33), side: 1, amount: SOL, t: t + 6, usd: 8n * USD, flags: 4 },
      { baker: TEAM, side: 0, amount: SOL, t: t + 7, usd: 16n * USD },
    ];
    chain.campaign({
      address: addr(2),
      creator: CREATOR,
      openedAt: t,
      joins: [...counted, ...left],
      finalizedAt: t + DAY,
    });
    const indexer = await chain.indexer();
    const [c] = campaignsOf(indexer);
    const joins = joinsByOpening(indexer).get(`${addr(2)}:1`)!;
    const result = countedOf(c!, joins, new Map([[BD_WALLET, FEB]]), prices, PARAMS);
    expect([result.usdMicros, [...result.wallets].sort(), result.held]).toEqual([
      300n * USD,
      [addr(30), addr(31)].sort(),
      null,
    ]);
    // A wallet the BD names later leaves out its joins from that time on only: what was counted stays counted.
    const later = countedOf(c!, joins, new Map([[BD_WALLET, t + 5]]), prices, PARAMS);
    expect([later.usdMicros, [...later.wallets].sort()]).toEqual([302n * USD, [addr(30), addr(31), BD_WALLET].sort()]);
  });
});
