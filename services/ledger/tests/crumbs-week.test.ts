/**
 * Purpose: the Crumbs fund's weeks and the voucher statement (Sprint 32; crumbs/week.ts, vouchers.ts), no cluster, on
 *          indexer files the real ingest built: a week closed once it is over, its cap 10% of its fee base, its
 *          redemptions placed oldest first by 1,000-Crumb units at US$2 each while they fit, a redemption larger than
 *          what is left placed in part and the rest waiting with the queue behind it (the review: the queue never
 *          stalls); refused before its end, twice, or without a price; a fee that disagrees with its snapshot left out of
 *          the base and named, never blocking the week; the voucher statement paying what the weeks placed, and
 *          re-issuing a refunded voucher principal only when the voucher was still valid at the refund.
 * Version: 0.1.0 (the review: placement by unit; a left-out fee)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { recordRedemption } from "../src/crumbs/redeem";
import { voucherStatement } from "../src/crumbs/vouchers";
import { closeWeek, voucherLamportsOf } from "../src/crumbs/week";
import { CRUMBS, PRICES } from "../src/domains";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { opened, resolved } from "../../indexer/tests/fake-chain";
import { entrySettled, voucherLoaded, voucherUsed } from "../../indexer/tests/fake-chain-v5";
import { A, answered, CREATOR, lost, PARAMS, prices, SEEDER, W05 } from "./crumbs-kit";
import { addr, Chain, configWith, DAY, FEB, MAR, SOL } from "./statement-kit";

describe("the Crumbs fund's weeks", () => {
  test("a week: its cap 10% of its fee base, redemptions placed oldest first by unit while they fit, once", async () => {
    const indexer = await lost({ badFee: true });
    const crumbs = openDomain(":memory:", CRUMBS);
    for (const [wallet, n, sig] of [
      [A, 1_000, "a1"],
      [SEEDER, 1_000, "b1"],
      [A, 31_000, "a2"], // US$62, more than the cap leaves: 29 units now, 2 waiting
      [SEEDER, 1_000, "b2"], // after it: waits, first come first served
    ] as const)
      recordRedemption(crumbs, answered(wallet, n), sig, 50_000n, W05 + 1_000);
    const asOf = asOfIndexer(indexer);
    const week = (name: string, p = prices()) =>
      closeWeek({ indexer, prices: p, crumbs, params: PARAMS, asOf, week: name, now: W05 + 8 * DAY });
    expect(() => week("2027-W06")).toThrow("is not over");
    expect(() => week("2027-W05", openDomain(":memory:", PRICES))).toThrow("no usable SOL/USD price");
    const w = week("2027-W05");
    const voucher = voucherLamportsOf(1_000, 15_000_000_000n, -8); // US$2 at US$150: 13,333,333 lamports
    const part = voucherLamportsOf(29_000, 15_000_000_000n, -8); // US$58: 386,666,666 lamports, rounded down once
    expect([w.feeBase, w.cap, voucher, part]).toEqual([4_200_000_000n, 420_000_000n, 13_333_333n, 386_666_666n]);
    expect(w.leftOut).toEqual([{ what: `${addr(13)}:1`, reason: expect.stringContaining("FeeCollected moved") }]);
    expect(w.placed.map((p) => [p.wallet, p.crumbs])).toEqual([
      [A, 1_000],
      [SEEDER, 1_000],
      [A, 29_000],
    ]);
    expect([w.used, w.waiting]).toEqual([2n * voucher + part, 2]);
    expect(w.used <= w.cap).toBe(true);
    expect(() => week("2027-W05")).toThrow("closed already");
    const row = crumbs.db.query("SELECT left_out FROM fund_weeks").get() as { left_out: string };
    expect(JSON.parse(row.left_out)).toHaveLength(1);
    const s = voucherStatement({ indexer, crumbs, asOf });
    expect(s.file.lines.map((l) => [l.wallet, l.earned]).sort()).toEqual(
      [
        [A, String(voucher + part)],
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
});
