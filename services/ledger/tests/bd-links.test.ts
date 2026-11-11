/**
 * Purpose: the link's life and the counted volume (Sprint 32; spec 1.0 §9.4; bd/delivery.ts, bd/links.ts,
 *          statements/joins.ts), no cluster: a long campaign's month is a delivery with 20 new wallets and US$2,000 of
 *          entries, a miss with 19 wallets or a micro-dollar less, and held while only an unpriced join could make it
 *          one; a wallet seen on the creator's campaigns before the month is not new; and the volume leaves out the
 *          creator's own joins, the BD's wallet, seeder and voucher-funded joins and a team key's, while counting the
 *          rest; a wallet the BD names later leaves out only its joins from that time (the review); an opening without
 *          a block time holds only a month it may fall in, by the known times around it, never an earlier, decided one
 *          (the second review); and a wallet whose first join may fall before the month is not counted new, so the
 *          month is held (the third review).
 * Version: 0.3.0 (the third review: newness by bounds; 0.2.0, an untimed opening)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { creatorView, deliveryOf } from "../src/bd/delivery";
import { PRICES } from "../src/domains";
import { paramsFromConfig } from "../src/prices/valuation";
import { campaignsOf, type Campaign } from "../src/statements/campaigns";
import { countedOf, joinsByOpening, type Join } from "../src/statements/joins";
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

  test("a wallet whose first join may fall before the month is not counted new: the month is held", () => {
    // A link from 10 March; 20 wallets join the long campaign after it, US$100 each. One of them also joined another
    // campaign at a time the chain did not give, between 20 February and 5 March (the third review).
    const campaign = (n: number, openedAt: number | null): Campaign =>
      ({
        address: addr(n),
        opening: 1,
        creator: CREATOR,
        team: false,
        origin: "Regular",
        openedAt,
        openedWithin: null,
      }) as Campaign;
    const join = (baker: string, t: number | null, within: Join["within"] = null): Join =>
      ({
        ...{ signature: `s${baker}${t}`, ixIndex: 0, innerIndex: 0, seq: 1, baker, side: "Yes", amount: SOL },
        usdMicros: 100n * USD,
        priceMissing: false,
        seeder: false,
        voucher: false,
        creator: false,
        house: false,
        late: 0,
        blockTime: t,
        within,
      }) as Join;
    const since = MAR + 10 * DAY;
    const longJoins = Array.from({ length: 20 }, (_, i) => join(addr(600 + i), since + 100 + i));
    const all = [campaign(5, FEB), campaign(6, FEB + 2 * DAY)];
    const view = (within: Join["within"]) =>
      creatorView(
        CREATOR,
        all,
        new Map([
          [`${addr(5)}:1`, longJoins],
          [`${addr(6)}:1`, [join(addr(600), null, within)]],
        ]),
      );
    const firstMonth = (within: Join["within"]) =>
      deliveryOf(view(within), "2027-03", since, new Map(), prices, PARAMS);
    expect(firstMonth({ floor: FEB + 20 * DAY, ceil: MAR + 5 * DAY })).toMatchObject({ state: "held" });
    expect(firstMonth({ floor: MAR + DAY, ceil: MAR + 5 * DAY })).toEqual({ state: "delivered" }); // inside March: new
  });
});
