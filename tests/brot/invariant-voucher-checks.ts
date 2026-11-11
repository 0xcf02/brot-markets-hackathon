/**
 * Purpose: Sprint 27's invariants in the randomized test (V5-PROGRAM-SPEC 1.0.4 section 8): I2′'s seeder and voucher
 *          totals, in the campaign and each Entry with its flags; I20 (a voucher is spent
 *          once or reclaimed once, and a refund never pays voucher principal to the baker) and I21 (`usd_micros`, with
 *          the price's flags and publish time, written once per join and never changed); and what an entry got back,
 *          the baker's part and its voucher principal sent to the fee vault together, for I3′, I4′ and I5′
 *          (invariant-checks.ts). The settlement's deltas tie the chain to the model's split (`entryParts`); these
 *          checks hold the split to the rule without its formula.
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 */
import type { Address } from "@solana/kit";

import { isLate, sideTotal, sumOf, winningSide, type Join, type ModelCampaign } from "./invariant-model";
import { voucherIn } from "./invariant-payouts";
import type { Harness } from "./invariant-harness";
import type { ChainView } from "./invariant-view";
import { vouchersOf } from "./invariant-vouchers";
import { decode } from "./layouts";
import { payoutOf } from "./money-model";
import * as P from "./program";
import { JOIN } from "./structs";

type Check = (c: ModelCampaign, v: ChainView, h: Harness) => string | null;
const paid = (c: ModelCampaign, kind: string, baker?: string) =>
  c.ledger
    .filter((l) => l.kind === kind && (baker === undefined || (kind === "voucher" ? l.of : l.to) === baker))
    .reduce((n, l) => n + l.amount, 0n);

/** What the entries got back, the voucher principal sent to the fee vault included: one baker's, or all of them. */
export const backOf = (c: ModelCampaign, baker?: string) => paid(c, "entry", baker) + paid(c, "voucher", baker);

/** I20, the refund's half: a settled baker never gets more than its own money's return; the principal only to the fee vault. */
const i20: Check = (c, v) => {
  for (const l of c.ledger) if (l.kind === "voucher" && l.to !== "fee") return `voucher principal paid to ${l.to}`;
  const s = c.snapshot;
  for (const baker of s ? c.settled : []) {
    const mine = c.joins.filter((j) => j.baker === baker);
    const own = mine.filter((j) => !j.voucher);
    const got = paid(c, "entry", baker);
    // A refund returns at most what the baker paid itself; a Split win, its share and its own late joins.
    const lateOwn = sumOf(own.filter((j) => isLate(c, j.at)));
    const early = mine.filter((j) => !isLate(c, j.at));
    const bound =
      s?.mode === "Split"
        ? payoutOf(sideTotal(early, winningSide(c)), s.distributable, s.winning) + lateOwn
        : sumOf(own);
    if (got > bound) return `${baker} got ${got}, above ${bound} without its voucher principal`;
    if (s?.mode === "Refund" && paid(c, "voucher", baker) !== voucherIn(mine))
      return `a Refund sent ${paid(c, "voucher", baker)} of ${voucherIn(mine)} voucher principal to the fee vault`;
  }
  const sent = paid(c, "voucher");
  return !v.campaign || v.campaign.voucher_to_fee === sent
    ? null
    : `voucher_to_fee ${v.campaign.voucher_to_fee}, model ${sent}`;
};

/** I21: each live Join holds the USD value, flags and publish time its join wrote (checked then against the mirror). */
const i21: Check = (c, _v, h) => {
  for (const j of c.joins) {
    if (!j.address || !j.usd) continue;
    const account = h.w.client.svm.getAccount(j.address as Address);
    // The tally closes each Join (tally_late_joins.rs); until then it must not change.
    if (!account.exists || account.data.length === 0) continue;
    const d = decode(JOIN, account.data);
    const seen = { flags: Number(d.flags), usd: d.usd_micros as bigint, publish: d.price_publish_time as bigint };
    if (seen.flags !== j.usd.flags || seen.usd !== j.usd.usd || seen.publish !== j.usd.publish)
      return `the Join ${j.address} holds ${show(seen)}, its join wrote ${show(j.usd)}`;
  }
  return null;
};
const show = (u: { flags: number; usd: bigint; publish: bigint }) => `flags ${u.flags}, ${u.usd} µUS$ at ${u.publish}`;

/** The YES and NO totals of some joins, by the field names the program gives them. */
const sides = (joins: Join[], name: string) => ({
  [`${name}_yes`]: sideTotal(joins, 0),
  [`${name}_no`]: sideTotal(joins, 1),
});

/** A field of the chain's record that differs from the model's, or null. */
const differs = (where: string, chain: Record<string, any>, want: Record<string, bigint | number>) => {
  for (const [field, value] of Object.entries(want))
    if (chain[field] !== value) return `${where} ${field} is ${chain[field]}, the joins give ${value}`;
  return null;
};

/**
 * I2′ (spec 1.0.4 section 8): the campaign's seeder and voucher totals are its seeder and voucher joins, the late
 * voucher part counted once a baker is tallied; each live Entry holds its own, with SEEDER and VOUCHER in its flags.
 */
const i2v: Check = (c, v) => {
  if (!v.campaign) return null;
  const tallied = c.joins.filter((j) => j.voucher && c.tallied.has(j.baker) && isLate(c, j.at));
  const seeders = c.joins.filter((j) => j.seeder);
  const vouchers = c.joins.filter((j) => j.voucher);
  const campaign = { ...sides(seeders, "seeder"), ...sides(vouchers, "voucher"), ...sides(tallied, "late_voucher") };
  const found = differs("the campaign's", v.campaign, campaign);
  if (found) return found;
  for (const [baker, entry] of v.entries) {
    const mine = c.joins.filter((j) => j.baker === baker);
    const own = (pick: (j: Join) => boolean | undefined) => mine.filter((j) => pick(j));
    const flags =
      (own((j) => j.seeder).length > 0 ? P.ENTRY_FLAG.Seeder : 0) |
      (own((j) => j.voucher).length > 0 ? P.ENTRY_FLAG.Voucher : 0);
    const late = own((j) => j.voucher && c.tallied.has(baker) && isLate(c, j.at));
    const want = {
      flags,
      ...sides(
        own((j) => j.voucher),
        "voucher",
      ),
      ...sides(late, "late_voucher"),
    };
    const wrong = differs(`${baker}'s Entry`, { ...entry, flags: Number(entry.flags) }, want);
    if (wrong) return wrong;
  }
  return null;
};

export const VOUCHER_CHECKS: [number, Check][] = [
  [2, i2v],
  [20, i20],
  [21, i21],
];

/** I20, the voucher's half: a live voucher holds its principal and its rent; a spent or reclaimed one, nothing. */
export function checkVouchers(h: Harness) {
  for (const v of vouchersOf(h)) {
    const account = h.w.client.svm.getAccount(v.address);
    const lamports = account.exists ? account.lamports : 0n;
    if (v.state === "live" ? lamports <= v.lamports : lamports !== 0n)
      throw new Error(`I20: the ${v.state} voucher ${v.address} holds ${lamports}`);
  }
}
