/**
 * Purpose: the Crumbs (Sprint 32; crumbs/accrual.ts, redeem.ts, snapshot.ts), no cluster, on indexer files the real
 *          ingest built: 1 Crumb per US$1 of on-time losing entries, rounded down per campaign, none for a seeder join or
 *          a winning entry, a seeder wallet's plain losing join earning as anyone's; a redemption queued only while the
 *          balance holds it beside the earlier ones, never twice for one nonce or one signature, never deleted; and the
 *          snapshot of a cutoff, private, counting only what came before it. The weeks and the voucher statement are in
 *          crumbs-week.test.ts.
 * Version: 0.1.0 (the review: the weeks moved out; a nonce and a signature each used once)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { accrualOf, balanceOf, redeemedOf } from "../src/crumbs/accrual";
import { recordRedemption } from "../src/crumbs/redeem";
import { crumbsSnapshot } from "../src/crumbs/snapshot";
import { CRUMBS } from "../src/domains";
import { asOfIndexer } from "../src/statements/facts";
import { openDomain } from "../src/store";
import { A, answered, B, lost, PARAMS, prices, SEEDER } from "./crumbs-kit";
import { DAY, FEB, MAR } from "./statement-kit";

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

  test("a redemption is queued while the balance holds it, each nonce and each signature once", async () => {
    const crumbs = openDomain(":memory:", CRUMBS);
    const redeem = (n: number, signature: string) => recordRedemption(crumbs, answered(A, n), signature, 2_999n, 1_000);
    expect(redeem(1_000, "s1")).toBe(1);
    expect(() => redeem(2_000, "s2")).toThrow("not enough Crumbs");
    expect(redeem(1_000, "s3")).toBe(2);
    expect(redeemedOf(crumbs, A)).toBe(2_000n);
    const again = answered(A, 1_000);
    expect(() => recordRedemption(crumbs, again, "s1", 9_999n, 1_000)).toThrow("UNIQUE"); // a signature once
    recordRedemption(crumbs, again, "s4", 9_999n, 1_000);
    expect(() => recordRedemption(crumbs, again, "s5", 9_999n, 1_000)).toThrow("UNIQUE"); // a nonce once
    expect(() => crumbs.db.run("DELETE FROM redemptions")).toThrow("never deleted");
  });

  test("the snapshot of a cutoff counts only what came before it; refused before the indexer reaches it", async () => {
    const indexer = await lost();
    const crumbs = openDomain(":memory:", CRUMBS);
    recordRedemption(crumbs, answered(A, 1_000), "x1", 2_999n, FEB + 3 * DAY);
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
