/**
 * Purpose: the draws of the randomized test's Sprint 27 operations (V5-PROGRAM-SPEC 1.0.4 sections 5.6 and 5.8): a
 *          voucher loaded and spent in one, or its steps apart (a spend with nothing to spend mostly loads one
 *          instead, so the next spend finds one), and the campaign a voucher's or a seeder's join names, most of the
 *          time one still taking entries. The operations themselves are in invariant-vouchers.ts and
 *          invariant-seeders.ts.
 * Version: 0.1.1 (Sprint 26: the voucher authority's rotation)
 * Sprint:  27 (seeders, USD at entry and vouchers); 26
 */
import { clock, type Harness, type Rng } from "./invariant-harness";
import { vouchersOf, type VoucherOp } from "./invariant-vouchers";

/** A voucher operation on a share of the join draws: mostly a load and spend in one, the steps apart otherwise. */
export function drawVoucherOp(h: Harness, r: Rng, pool: readonly number[], baker: number): VoucherOp {
  const roll = r.next();
  const side = r.next() < 0.5 ? 0 : 1;
  const amount = r.big(10_000_000n, 2_000_000_000n);
  const kept = vouchersOf(h);
  const live = kept.map((v, i) => [v, i] as const).filter(([v]) => v.state === "live");
  const c = takingFirst(h, r, pool, roll >= 0.6 ? 1 : 0.9);
  const t = clock(h);
  const spendable = live.filter(([v]) => t < v.expiresAt);
  // Sprint 26: the voucher authority moved off the bank and back, on the voucher joins' last 3% (the same draws).
  if (roll >= 0.37 && roll < 0.4) return { k: "voucherRole" };
  // A spend with nothing to spend, or nowhere to spend it, mostly loads a voucher instead, for the next spend to find.
  const idle = roll >= 0.6 && roll < 0.8 && (spendable.length === 0 || !takes(h, c, t)) && r.next() < 0.6;
  if (roll < 0.4) return { k: "voucherJoin", c, baker, side, amount };
  if (roll < 0.6 || kept.length === 0 || idle) {
    // One in eight holds nothing, one in eight is signed by a key without the role.
    const quirk = r.next();
    const who = quirk >= 0.125 && quirk < 0.25 ? "stranger" : "authority";
    return { k: "voucherLoad", baker, amount: quirk < 0.125 ? 0n : amount, who };
  }
  // A spend mostly of a voucher not yet expired, a reclaim of a live one (half of them not yet expired); a live one
  // otherwise (an expired spend), or one spent or reclaimed already (a second try, I20).
  const dead = kept.map((v, i) => [v, i] as const).filter(([v]) => v.state !== "live");
  const pickOf = (from: (typeof live)[number][]) => {
    const roll = r.next();
    if (from.length > 0 && roll < 0.75) return r.pick(from)[1];
    if (live.length > 0 && roll < 0.875) return r.pick(live)[1];
    return dead.length > 0 ? r.pick(dead)[1] : r.int(0, kept.length - 1);
  };
  if (roll < 0.8) return { k: "voucherSpend", c, v: pickOf(spendable), side };
  return { k: "voucherReclaim", v: pickOf(r.next() < 0.5 ? spendable : live) };
}

/**
 * A campaign still taking entries on `share` of the draws (a kept voucher's spend, every one: its own refusals are the
 * voucher's); any open one otherwise, so the join's refusals still run.
 */
export function takingFirst(h: Harness, r: Rng, pool: readonly number[], share = 0.9): number {
  const t = clock(h);
  const taking = pool.filter((i) => takes(h, i, t));
  return r.pick(taking.length > 0 && r.next() < share ? taking : pool);
}

const takes = (h: Harness, i: number, t: bigint) => h.camps[i].phase === "Open" && t < h.camps[i].entriesCloseAt;
