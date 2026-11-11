/**
 * Purpose: the Crumbs fund's weeks and the voucher statement (Sprint 32; crumbs/week.ts, vouchers.ts), no cluster, on
 *          indexer files the real ingest built: a week closed once it is over, its cap 10% of its fee base, its
 *          redemptions placed oldest first by 1,000-Crumb units at US$2 each while they fit, a redemption larger than
 *          what is left placed in part and the rest waiting with the queue behind it (the review: the queue never
 *          stalls), the next week placing what waited first; refused before its end, twice, or without a price; no
 *          redemption placed beyond its Crumbs (the second review's trigger); a fee that disagrees with its snapshot
 *          left out of the base and named, never blocking the week; the voucher statement paying what the weeks placed,
 *          and re-issuing a refunded voucher principal only when the voucher was still valid at the refund, the valid
 *          one's share when several funded the entries.
 * Version: 0.2.0 (the second review: the next week, the trigger, two vouchers; 0.1.0, placement by unit)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { recordRedemption } from "../src/crumbs/redeem";
import { voucherStatement } from "../src/crumbs/vouchers";
import { usdcHeldCount, USDC_NOT_LAMPORTS } from "../src/statements/usdc-held";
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

  test("the next week places what waited first, and no redemption is ever placed beyond its Crumbs", async () => {
    const indexer = await lost({ week6: true });
    const crumbs = openDomain(":memory:", CRUMBS);
    for (const [wallet, n, sig] of [
      [A, 1_000, "a1"],
      [SEEDER, 1_000, "b1"],
      [A, 31_000, "a2"],
      [SEEDER, 1_000, "b2"],
    ] as const)
      recordRedemption(crumbs, answered(wallet, n), sig, 50_000n, W05 + 1_000);
    const asOf = asOfIndexer(indexer);
    const week = (name: string) =>
      closeWeek({ indexer, prices: prices(2), crumbs, params: PARAMS, asOf, week: name, now: W05 + 15 * DAY });
    expect(week("2027-W05").placed.map((p) => p.crumbs)).toEqual([1_000, 1_000, 29_000]);
    const w6 = week("2027-W06"); // a 1 SOL fee: a 0.1 SOL cap, room for 7 units
    expect([w6.cap, w6.placed.map((p) => [p.wallet, p.crumbs]), w6.waiting]).toEqual([
      100_000_000n,
      [
        [A, 2_000],
        [SEEDER, 1_000],
      ],
      0,
    ]);
    const a2 = (crumbs.db.query("SELECT id FROM redemptions WHERE signature = 'a2'").get() as { id: number }).id;
    expect(() =>
      crumbs.db.run("INSERT INTO placements (redemption, week, crumbs, lamports) VALUES (?, '2027-W07', 1000, '1')", [
        a2,
      ]),
    ).toThrow("never placed beyond its Crumbs");
  });

  test("a refunded voucher principal is re-issued only when the voucher was still valid at the refund", async () => {
    for (const [settledAt, reissued] of [
      [MAR, "1000000000"],
      [MAR + 20 * DAY, "0"],
    ] as const) {
      const s = await refunded([EARLY], settledAt);
      expect(s.reissues.map((r) => r.reissued)).toEqual([reissued]);
      expect(s.file.lines.length).toBe(reissued === "0" ? 0 : 1);
    }
    // Two vouchers funded the entries, one expired at the refund: the share of the one still valid (the review).
    expect((await refunded([EARLY, LATE], MAR + 20 * DAY)).reissues.map((r) => r.reissued)).toEqual(["1000000000"]);
  });

  test("RT-1: a USDC campaign's refunded principal is held, never re-issued as lamports", async () => {
    const s = await refunded([EARLY], MAR, 1);
    expect(s.reissues).toEqual([]);
    expect(s.file.lines).toEqual([]);
    expect(s.held).toEqual([{ what: `${addr(12)}:1:${A}`, reason: USDC_NOT_LAMPORTS }]);
    expect(usdcHeldCount(s.held)).toBe(1);
  });
});

const EARLY = { id: addr(50), expiresAt: 1_805_184_000n }; // 2027-03-16T08:00:00Z
const LATE = { id: addr(51), expiresAt: 1_808_000_000n }; // in April 2027

/** A voided campaign whose entries A funded with `vouchers` (1 SOL each), its refund settled at `settledAt`. */
async function refunded(vouchers: readonly { id: string; expiresAt: bigint }[], settledAt: number, currency = 0) {
  const [chain, C, n] = [new Chain(), addr(12), BigInt(vouchers.length)];
  const loaded = vouchers.map((v) => {
    const e = voucherLoaded(v.id, A, addr(9), SOL);
    return { ...e, data: { ...e.data, expiresAt: v.expiresAt } };
  });
  chain.add(FEB, [configWith(), ...loaded]);
  chain.add(FEB + 100, [opened(C, { creator: CREATOR, id: 3n, origin: 0, tier: 1, currency })]);
  vouchers.forEach((v, i) =>
    chain.add(FEB + 200 + i, [voucherUsed(C, BigInt(i + 1), A, 0, SOL, [SOL * BigInt(i + 1), 0n], v.id)]),
  );
  chain.add(FEB + 300, [resolved(C, n + 1n, 3)]);
  const totals = { winningTotal: 0n, losingTotal: 0n, refundedLate: 0n, feeTotal: 0n, fromPot: 0n, fromFee: 0n };
  const finalized = { campaign: C, seq: n + 2n, settleMode: 3, ...totals, distributable: 0n };
  chain.add(FEB + 400, [{ name: "CampaignFinalized", data: finalized }]);
  chain.add(settledAt, [entrySettled(C, n + 3n, A, 0n, 3, 0n, SOL * n)]);
  const indexer = await chain.indexer();
  return voucherStatement({ indexer, crumbs: openDomain(":memory:", CRUMBS), asOf: asOfIndexer(indexer) });
}
