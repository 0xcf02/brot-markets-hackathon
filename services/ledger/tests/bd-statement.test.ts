/**
 * Purpose: the BD statement's vectors (Sprint 32; spec 1.0 §9.4; bd/rules.ts), no cluster, on indexer files the real
 *          ingest built from SDK-encoded events: a band's edge (US$100,000 is still 10%, a micro-dollar more is 13.33%,
 *          2/15 of the fee), each commission rounded down once per campaign; the 25% cap per campaign, cutting the
 *          referral first; the referral's 90th day from the registration in force (the last second pays, the next does
 *          not); the month of grace (one month without a delivery keeps the link, a second ends it, a later campaign
 *          belongs to no BD); the US$1M month (exactly US$1,000,000 pays 1,000 USDC once the month is over, a
 *          micro-dollar less does not, nor an open month); a wallet change that leaves what was earned before with the
 *          old wallet; and the holds: a join with no price holds its month's band, paid meanwhile at the band what is
 *          valued already reaches (a lower bound), then at the band the price ledger's value lifts it to (the review: a
 *          statement never shrinks); a fee that disagrees with its snapshot is never paid.
 * Version: 0.1.0 (the review: a held month paid at its lower bound; the registry's effective times)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { campaignShares, partOf } from "../src/bd/rules";
import { bdStatement, forBd } from "../src/bd/statement";
import { BD, PRICES } from "../src/domains";
import { FIXED_PAY_UNITS } from "../src/payouts/usdc";
import { storePrice } from "../src/prices/recorder";
import { paramsFromConfig } from "../src/prices/valuation";
import { REGISTRY_DELAY } from "../src/record-rows";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { addr, APR, Chain, configWith, DAY, FEB, MAR, MAY, SOL, teamKey, USD } from "./statement-kit";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const [CREATOR, BD_WALLET, BD2_WALLET, NEW_WALLET] = [addr(10), addr(11), addr(12), addr(13)];
const bakers = (from: number) => [addr(100 + from), addr(101 + from)];

/** A registry: bd-1 (and bd-2, referred by bd-1, when asked), with links; each record at its own time. */
async function registry(o: { linkAt: number; referred?: number; walletChangeAt?: number; bd2LinkAt?: number }) {
  const team = await teamKey();
  const store = openDomain(":memory:", BD);
  const put = async (kind: string, subject: string, body: unknown, at: number) =>
    appendBdRecord(store, await team.sign(store, "bd", kind, subject, body, at), team.options(at));
  await put("bd.register", "bd-1", { payout_wallet: BD_WALLET, referred_by: null }, o.linkAt - 10);
  if (o.referred !== undefined)
    await put("bd.register", "bd-2", { payout_wallet: BD2_WALLET, referred_by: "bd-1" }, o.referred);
  const linked = o.referred === undefined ? "bd-1" : "bd-2";
  await put("bd.link", linked, { creator: CREATOR }, o.bd2LinkAt ?? o.linkAt);
  if (o.walletChangeAt !== undefined) await put("bd.wallet", "bd-1", { payout_wallet: NEW_WALLET }, o.walletChangeAt);
  return bdRegistryOf(store);
}

/** A two-sided campaign of CREATOR: `usd` of entries split 60/40, NO wins, finalized and collected at `t`. */
function campaign(chain: Chain, n: number, t: number, usd: bigint, more: { price?: boolean; offset?: bigint } = {}) {
  const [yes, no] = bakers(n * 2);
  const unpriced = more.price === false;
  const yesUsd = unpriced ? 0n : (usd * 40n) / 100n;
  return chain.campaign({
    ...{ address: addr(n), creator: CREATOR, openedAt: t, id: BigInt(n), feeOffset: more.offset },
    joins: [
      { baker: yes!, side: 0, amount: 40n * SOL, t: t + 10, usd: yesUsd, flags: unpriced ? 8 : 0 },
      { baker: no!, side: 1, amount: 60n * SOL, t: t + 20, usd: usd - (usd * 40n) / 100n },
    ],
    ...{ outcome: 2, finalizedAt: t + 2 * DAY, collectedAt: t + 2 * DAY + 60 },
  });
}

type Reg = Awaited<ReturnType<typeof registry>>;
async function statementOf(chain: Chain, reg: Reg, prices = openDomain(":memory:", PRICES)) {
  const indexer = await chain.indexer();
  return bdStatement({ indexer, prices, params: PARAMS, asOf: asOfIndexer(indexer), registry: reg });
}

const earned = (s: Awaited<ReturnType<typeof statementOf>>, wallet: string) =>
  s.file.lines.find((l) => l.wallet === wallet);

describe("the BD statement", () => {
  test("a band's edge: US$100,000 is 10%, a micro-dollar more is 13.33% (2/15), rounded down per campaign", async () => {
    for (const [usd, rate] of [
      [100_000n * USD, { num: 1n, den: 10n }],
      [100_000n * USD + 1n, { num: 2n, den: 15n }],
    ] as const) {
      const chain = new Chain();
      chain.add(FEB, [configWith()]);
      const fee = campaign(chain, 1, FEB + DAY, usd);
      const s = await statementOf(chain, await registry({ linkAt: FEB + 100 }));
      expect(fee).toBe(4n * SOL); // 10% of the 40 SOL losing side
      expect(earned(s, BD_WALLET)?.earned).toBe(partOf(fee, rate).toString());
      expect(s.months[0]).toMatchObject({ month: "2027-02", band: rate.den === 10n ? "10%" : "13.33%", closed: false });
    }
  });

  test("the 25% cap per campaign: band and referral within it, the referral cut first", () => {
    expect(campaignShares(1_000_003n, { num: 1n, den: 5n }, true)).toEqual({
      commission: 200_000n,
      referral: 50_000n,
      cap: 250_000n,
    });
    expect(campaignShares(1_000_000n, { num: 21n, den: 100n }, true)).toEqual({
      commission: 210_000n,
      referral: 40_000n,
      cap: 250_000n,
    });
    expect(campaignShares(1_000_000n, { num: 30n, den: 100n }, true)).toEqual({
      commission: 250_000n,
      referral: 0n,
      cap: 250_000n,
    });
    expect(campaignShares(999n, { num: 2n, den: 15n }, false)).toEqual({ commission: 133n, referral: 0n, cap: 249n });
  });

  test("the referral's 90th day: finalized at its last second pays 5%, a second later does not", async () => {
    const registered = FEB + 1_000;
    for (const [offset, paid] of [
      [-1, true],
      [0, false],
    ] as const) {
      const chain = new Chain();
      chain.add(FEB, [configWith()]);
      [FEB + 2 * DAY, MAR + DAY, APR + DAY].forEach((t, n) => campaign(chain, 20 + n, t, 10_000n * USD)); // deliveries
      const finalizedAt = registered + REGISTRY_DELAY + 90 * DAY + offset; // from the registration in force
      campaign(chain, 2, finalizedAt - 2 * DAY, 10_000n * USD);
      const reg = await registry({ linkAt: FEB + 100, referred: registered, bd2LinkAt: registered + 5 });
      const s = await statementOf(chain, reg);
      const edge = s.campaigns.find((c) => c.campaign === `${addr(2)}:1`)!;
      expect([edge.bd, edge.commission]).toEqual(["bd-2", partOf(4n * SOL, { num: 1n, den: 10n }).toString()]);
      expect([edge.referrer, edge.referral]).toEqual(paid ? ["bd-1", "200000000"] : [null, "0"]);
      expect(earned(s, BD_WALLET)?.components?.referral).toBe(String(200_000_000 * (paid ? 4 : 3)));
      // Each BD's own file: bd-2's never names bd-1's wallet or share; bd-1's lists its referrals' campaigns.
      expect(JSON.stringify(forBd(s, "bd-2")).includes(BD_WALLET)).toBe(false);
      expect(forBd(s, "bd-1").referrals.length).toBe(paid ? 4 : 3);
    }
  });

  test("the month of grace: one month without a delivery keeps the link, a second ends it", async () => {
    const kept = new Chain();
    kept.add(FEB, [configWith()]);
    campaign(kept, 3, FEB + DAY, 1_000n * USD); // February: a delivery
    campaign(kept, 4, APR + DAY, 1_000n * USD); // March missed (the grace); April's opening is a delivery
    kept.add(MAY + DAY, [configWith()]);
    const s1 = await statementOf(kept, await registry({ linkAt: FEB + 100 }));
    expect(s1.campaigns.map((c) => c.month)).toEqual(["2027-02", "2027-04"]);
    const ended = new Chain();
    ended.add(FEB, [configWith()]);
    campaign(ended, 5, FEB + DAY, 1_000n * USD); // March and April missed: the link ends on 1 May
    campaign(ended, 6, MAY + DAY, 1_000n * USD);
    ended.add(MAY + 9 * DAY, [configWith()]);
    const s2 = await statementOf(ended, await registry({ linkAt: FEB + 100 }));
    expect(s2.campaigns.map((c) => c.campaign)).toEqual([`${addr(5)}:1`]);
  });

  test("the US$1M month: exactly US$1,000,000 pays 1,000 USDC once the month is over; less, or an open month, does not", async () => {
    for (const [usd, after, paid] of [
      [1_000_000n * USD, MAR + DAY, true],
      [1_000_000n * USD - 1n, MAR + DAY, false],
      [1_000_000n * USD, FEB + 20 * DAY, false],
    ] as const) {
      const chain = new Chain();
      chain.add(FEB, [configWith()]);
      campaign(chain, 7, FEB + DAY, usd);
      chain.add(after, [configWith()]);
      const s = await statementOf(chain, await registry({ linkAt: FEB + 100 }));
      expect(earned(s, BD_WALLET)?.earned_usdc).toBe(paid ? FIXED_PAY_UNITS.toString() : undefined);
    }
  });

  test("a wallet change leaves what was earned before with the old wallet", async () => {
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    campaign(chain, 8, FEB + DAY, 1_000n * USD);
    campaign(chain, 9, FEB + 10 * DAY, 1_000n * USD);
    const s = await statementOf(chain, await registry({ linkAt: FEB + 100, walletChangeAt: FEB + 5 * DAY }));
    expect([earned(s, BD_WALLET)?.earned, earned(s, NEW_WALLET)?.earned]).toEqual(["400000000", "400000000"]);
  });

  test("held: a join with no price holds its month's band, paid at its lower bound meanwhile; a bad fee never", async () => {
    const chain = new Chain();
    chain.add(FEB, [configWith()]);
    campaign(chain, 10, FEB + DAY, 160_000n * USD, { price: false }); // US$96,000 valued; the 40 SOL YES side not
    const reg = await registry({ linkAt: FEB + 100 });
    const prices = openDomain(":memory:", PRICES);
    const held = await statementOf(chain, reg, prices);
    expect(earned(held, BD_WALLET)?.earned).toBe("400000000"); // the lower bound: 10% of the 4 SOL fee
    expect(held.months[0]).toMatchObject({ band: "10% (a lower bound)", volume_usd_micros: String(96_000n * USD) });
    expect(held.held[0]?.reason).toEqual(expect.stringMatching(/^the band may rise: .*no usable SOL\/USD price/));
    const row = { publishTime: BigInt(FEB + DAY + 5), price: 15_000_000_000n, conf: 1n, exponent: -8 };
    storePrice(prices, { ...row, postedSlot: 1n, source: "chain" }, 0); // 40 SOL at US$150: US$6,000 more
    const priced = await statementOf(chain, reg, prices);
    expect(earned(priced, BD_WALLET)?.earned).toBe(partOf(4n * SOL, { num: 2n, den: 15n }).toString()); // 13.33%
    expect([priced.months[0]?.band, priced.held]).toEqual(["13.33%", []]);
    const wrong = new Chain();
    wrong.add(FEB, [configWith()]);
    campaign(wrong, 11, FEB + DAY, 1_000n * USD, { offset: 1n });
    const s = await statementOf(wrong, reg);
    expect([s.file.lines.length, s.held[0]?.reason]).toEqual([0, expect.stringContaining("FeeCollected moved")]);
  });
});
