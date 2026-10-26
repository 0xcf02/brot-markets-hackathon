/**
 * Purpose: the Crumbs (Sprint 32; crumbs/accrual.ts, redeem.ts, week.ts, vouchers.ts, snapshot.ts), no cluster, on
 *          indexer files the real ingest built: 1 Crumb per US$1 of on-time losing entries, rounded down per campaign,
 *          none for a seeder join or a winning entry, a seeder wallet's plain losing join earning as anyone's; a
 *          redemption queued only while the balance holds it beside the earlier ones, never twice for one nonce; a week
 *          closed once it is over, its cap 10% of its fee base, its redemptions placed oldest first at US$2 per 1,000
 *          Crumbs while they fit, the next waiting, and refused before its end, twice, or without a price; the voucher
 *          statement paying what the weeks placed, and re-issuing a refunded voucher principal only when the voucher
 *          was still valid at the refund; and the snapshot of a cutoff, private, counting only what came before it.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { accrualOf, balanceOf, redeemedOf } from "../src/crumbs/accrual";
import { createChallenges } from "../src/crumbs/challenges";
import { recordRedemption } from "../src/crumbs/redeem";
import { crumbsSnapshot } from "../src/crumbs/snapshot";
import { voucherStatement } from "../src/crumbs/vouchers";
import { closeWeek, voucherLamportsOf } from "../src/crumbs/week";
import { CRUMBS, PRICES } from "../src/domains";
import { storePrice } from "../src/prices/recorder";
import { paramsFromConfig } from "../src/prices/valuation";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { opened, resolved } from "../../indexer/tests/fake-chain";
import { entrySettled, voucherLoaded, voucherUsed } from "../../indexer/tests/fake-chain-v5";
import { addr, Chain, configWith, DAY, FEB, MAR, SOL, USD } from "./statement-kit";

const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const [CREATOR, A, B, SEEDER] = [addr(1), addr(2), addr(3), addr(4)];
const W05 = FEB; // 2027-W05 runs from Monday 1 February 2027

/** Two campaigns where A and the seeder lose; the fees collected in week 5. */
async function lost() {
  const chain = new Chain();
  chain.add(FEB, [configWith()]);
  chain.campaign({
    ...{ address: addr(10), creator: CREATOR, openedAt: FEB + 100, id: 1n, outcome: 2 },
    joins: [
      { baker: A, side: 0, amount: 30n * SOL, t: FEB + 200, usd: 2_999_999_999n }, // 2,999 Crumbs
      { baker: SEEDER, side: 0, amount: 10n * SOL, t: FEB + 201, usd: 1_000n * USD, flags: 2 }, // a seeder join: none
      { baker: SEEDER, side: 0, amount: SOL, t: FEB + 202, usd: 150n * USD }, // its plain join: 150
      { baker: B, side: 1, amount: 40n * SOL, t: FEB + 203, usd: 6_000n * USD }, // the winner: none
    ],
    ...{ finalizedAt: FEB + DAY, collectedAt: FEB + DAY + 10 },
  });
  chain.campaign({
    ...{ address: addr(11), creator: CREATOR, openedAt: FEB + 300, id: 2n, outcome: 2 },
    joins: [
      { baker: A, side: 0, amount: SOL, t: FEB + 400, usd: 999_999n }, // 0 Crumbs
      { baker: B, side: 1, amount: SOL, t: FEB + 401, usd: 150n * USD },
    ],
    ...{ finalizedAt: FEB + 2 * DAY, collectedAt: FEB + 2 * DAY + 10 },
  });
  chain.add(FEB + 8 * DAY, [configWith()]); // the chain time past week 5
  return chain.indexer();
}

const prices = () => {
  const p = openDomain(":memory:", PRICES);
  storePrice(
    p,
    {
      publishTime: BigInt(W05 + 7 * DAY - 30),
      price: 15_000_000_000n,
      conf: 1n,
      exponent: -8,
      postedSlot: 1n,
      source: "chain",
    },
    0,
  );
  return p;
};

describe("the Crumbs", () => {
  test("1 per US$1 of on-time losing entries, per campaign, rounded down; seeder joins and winners none", async () => {
    const indexer = await lost();
    const rows = accrualOf(indexer, prices(), PARAMS);
    const of = (w: string) =>
      balanceOf(
        rows.filter((r) => r.baker === w),
        0n,
      ).earned;
    expect([of(A), of(SEEDER), of(B)]).toEqual([2_999n, 150n, 0n]);
    expect(rows.filter((r) => r.baker === A).map((r) => r.crumbs)).toEqual([2_999n, 0n]);
  });

  test("a redemption is queued while the balance holds it, each nonce once", async () => {
    const crumbs = openDomain(":memory:", CRUMBS);
    const challenges = createChallenges({ cluster: "devnet", now: () => 1_000 });
    const redeem = (n: number, signature: string) =>
      recordRedemption(crumbs, challenges.issue(A, "redeem", n), signature, 2_999n, 1_000);
    expect(redeem(1_000, "s1")).toBe(1);
    expect(() => redeem(2_000, "s2")).toThrow("not enough Crumbs");
    expect(redeem(1_000, "s3")).toBe(2);
    expect(redeemedOf(crumbs, A)).toBe(2_000n);
    expect(() => crumbs.db.run("DELETE FROM redemptions")).toThrow("never deleted");
  });

  test("a week: its cap 10% of its fee base, redemptions placed oldest first while they fit, once", async () => {
    const indexer = await lost();
    const crumbs = openDomain(":memory:", CRUMBS);
    const challenges = createChallenges({ cluster: "devnet", now: () => W05 + 1_000 });
    for (const [wallet, n, sig] of [
      [A, 1_000, "a1"],
      [SEEDER, 1_000, "b1"],
      [A, 31_000, "a2"], // US$62: 413,333,333 lamports, above what the cap leaves
      [SEEDER, 1_000, "b2"], // after it: waits too, first come first served
    ] as const)
      recordRedemption(crumbs, challenges.issue(wallet, "redeem", n), sig, 50_000n, W05 + 1_000);
    const asOf = asOfIndexer(indexer);
    const week = (name: string, p = prices()) =>
      closeWeek({ indexer, prices: p, crumbs, params: PARAMS, asOf, week: name, now: W05 + 8 * DAY });
    expect(() => week("2027-W06")).toThrow("is not over");
    expect(() => week("2027-W05", openDomain(":memory:", PRICES))).toThrow("no usable SOL/USD price");
    const w = week("2027-W05");
    const voucher = voucherLamportsOf(1_000, 15_000_000_000n, -8); // US$2 at US$150: 13,333,333 lamports
    expect([w.feeBase, w.cap, voucher]).toEqual([4_200_000_000n, 420_000_000n, 13_333_333n]); // 10% of 41 + 1 SOL
    expect([w.placed.map((p) => p.wallet), w.used, w.waiting]).toEqual([[A, SEEDER], 2n * voucher, 2]);
    expect(() => week("2027-W05")).toThrow("closed already");
    const s = voucherStatement({ indexer, crumbs, asOf });
    expect(s.file.lines.map((l) => [l.wallet, l.earned]).sort()).toEqual(
      [
        [A, String(voucher)],
        [SEEDER, String(voucher)],
      ].sort(),
    );
  });

  test("a refunded voucher principal is re-issued only when the voucher was still valid at the refund", async () => {
    const VOUCHER = addr(50);
    for (const [settledAt, reissued] of [
      [MAR, "1000000000"],
      [MAR + 20 * DAY, "0"],
    ] as const) {
      const chain = new Chain();
      chain.add(FEB, [configWith(), voucherLoaded(VOUCHER, A, addr(9), SOL)]); // expires 2027-03-16T08:00:00Z
      const C = addr(12);
      chain.add(FEB + 100, [opened(C, { creator: CREATOR, id: 3n, origin: 0, tier: 1 })]);
      chain.add(FEB + 200, [voucherUsed(C, 1n, A, 0, SOL, [SOL, 0n], VOUCHER)]);
      chain.add(FEB + 300, [resolved(C, 2n, 3)]);
      chain.add(FEB + 400, [
        {
          name: "CampaignFinalized",
          data: {
            campaign: C,
            seq: 3n,
            settleMode: 3,
            winningTotal: 0n,
            losingTotal: 0n,
            refundedLate: 0n,
            feeTotal: 0n,
            fromPot: 0n,
            fromFee: 0n,
            distributable: 0n,
          },
        },
      ]);
      chain.add(settledAt, [entrySettled(C, 4n, A, 0n, 3, 0n, SOL)]);
      const indexer = await chain.indexer();
      const s = voucherStatement({ indexer, crumbs: openDomain(":memory:", CRUMBS), asOf: asOfIndexer(indexer) });
      expect(s.reissues.map((r) => r.reissued)).toEqual([reissued]);
      expect(s.file.lines.length).toBe(reissued === "0" ? 0 : 1);
    }
  });

  test("the snapshot of a cutoff counts only what came before it; refused before the indexer reaches it", async () => {
    const indexer = await lost();
    const crumbs = openDomain(":memory:", CRUMBS);
    const challenges = createChallenges({ cluster: "devnet", now: () => FEB + 3 * DAY });
    recordRedemption(crumbs, challenges.issue(A, "redeem", 1_000), "x1", 2_999n, FEB + 3 * DAY);
    const at = (t: number) =>
      crumbsSnapshot({ indexer, prices: prices(), params: PARAMS, crumbs, asOf: asOfIndexer(indexer), at: t });
    const early = at(FEB + DAY + 100); // the first campaign only, before the redemption
    expect(early.wallets.find((w) => w.wallet === A)).toEqual({
      wallet: A,
      earned: "2999",
      redeemed: "0",
      balance: "2999",
      pending: 0,
    });
    expect(at(FEB + 4 * DAY).wallets.find((w) => w.wallet === A)?.balance).toBe("1999");
    expect(() => at(MAR)).toThrow("has not reached");
    expect(early.draft).toBe("a draft, not a promise");
  });
});
