/**
 * Purpose: closing one week of the Crumbs fund (V5-PROGRAM-SPEC 1.0 §9.3: "issued in weekly batches by the voucher
 *          authority, from a fund of at most 10% of the week's fees"; Sprint 32): once the indexer's chain time has
 *          passed the week's end, the week's fee base (each Split whose fee was collected in it,
 *          statements/campaigns.ts) sets its cap, 10% of it rounded down [FD]; the redemptions queued before the week's
 *          end are placed in it oldest first, 1,000-Crumb unit by unit, each unit a US$2 voucher at the price ledger's
 *          SOL/USD nearest the week's end within the config's age, rounded down to the lamport once per placement, as
 *          long as the cap holds them; what does not fit waits for the next week, keeping its place [PROP: first come,
 *          first served; since the review a redemption larger than one week's cap is placed over several, so it never
 *          stalls the queue]. A fee that cannot be counted (no block time, or one that disagrees with its snapshot) is
 *          left out of the base and named in the week's row (`left_out`): the cap can only be smaller, never above 10%
 *          of what Brot received. Written once, in one IMMEDIATE transaction that also reads the queue and the last
 *          closed week (the second review: two closes at once never place the same units; a trigger also keeps
 *          placements within their redemption), never changed (crumbs/schema.ts). Refused, writing nothing, before the
 *          week is over, for a week already closed or earlier than the last closed one, and without a usable price at
 *          its end. The voucher statement (crumbs/vouchers.ts) then pays the placements. Logs nothing.
 * Version: 0.2.0 (the second review: one IMMEDIATE transaction; 0.1.0, placement by unit, an uncountable fee left out)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { partOf } from "../bd/rules";
import { lamportsOfUsdMicros, priceNear, type ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import { campaignsOf } from "../statements/campaigns";
import { NotComplete, type AsOf, type IndexerFile } from "../statements/facts";
import { weekEnd, weekStart } from "../statements/time";
import { CRUMBS_PER_VOUCHER, FUND_RATE, VOUCHER_USD_MICROS } from "./rules";

/** A week that is not closed, with the reason; nothing was written. */
export class WeekRefused extends Error {
  override name = "WeekRefused";
}

export type Placed = { id: number; wallet: string; crumbs: number; lamports: bigint };
export type WeekClose = {
  week: string;
  feeBase: bigint;
  leftOut: { what: string; reason: string }[];
  cap: bigint;
  used: bigint;
  price: { price: bigint; exponent: number; publishTime: bigint; rule: string };
  placed: Placed[];
  waiting: number;
};

/** The fee base of the Splits whose fee was collected in `[from, to)`, and the fees that could not be counted. */
export function weekFeeBase(indexer: IndexerFile, from: number, to: number) {
  let total = 0n;
  const leftOut: { what: string; reason: string }[] = [];
  for (const c of campaignsOf(indexer)) {
    if (c.fee === null) continue;
    const what = `${c.address}:${c.opening}`;
    if (c.fee.at === null) leftOut.push({ what, reason: "a fee collected with no block time" });
    else if (c.fee.at < from || c.fee.at >= to) continue;
    else if ("held" in c.fee) leftOut.push({ what, reason: c.fee.held });
    else total += c.fee.base;
  }
  return { total, leftOut };
}

/** The voucher lamports of `crumbs` Crumbs at a price: US$2 per 1,000, rounded down. */
export const voucherLamportsOf = (crumbs: number, price: bigint, exponent: number): bigint =>
  lamportsOfUsdMicros((BigInt(crumbs) / BigInt(CRUMBS_PER_VOUCHER)) * VOUCHER_USD_MICROS, price, exponent);

type Queued = { id: number; wallet: string; crumbs: number; placed: number };

/** The queue placed oldest first, by units, as far as `cap` holds them (a binary search: `lamportsOf` only grows). */
function place(queued: readonly Queued[], cap: bigint, lamportsOf: (crumbs: number) => bigint) {
  const placed: Placed[] = [];
  let used = 0n;
  for (const r of queued) {
    let [units, top] = [0, (r.crumbs - r.placed) / CRUMBS_PER_VOUCHER];
    while (units < top) {
      const mid = Math.ceil((units + top) / 2);
      if (used + lamportsOf(mid * CRUMBS_PER_VOUCHER) <= cap) units = mid;
      else top = mid - 1;
    }
    if (units === 0) continue;
    const lamports = lamportsOf(units * CRUMBS_PER_VOUCHER);
    used += lamports;
    placed.push({ id: r.id, wallet: r.wallet, crumbs: units * CRUMBS_PER_VOUCHER, lamports });
  }
  return { placed, used };
}

export function closeWeek(i: {
  indexer: IndexerFile;
  prices: Store;
  crumbs: Store;
  params: ValuationParams;
  asOf: AsOf;
  week: string;
  now: number;
}): WeekClose {
  const [from, to] = [weekStart(i.week), weekEnd(i.week)];
  if (i.asOf.chainTime < to) throw new NotComplete(`${i.week} is not over in the indexer's chain time`);
  const price = priceNear(i.prices, BigInt(to), i.params);
  if (price === null) throw new WeekRefused(`no usable SOL/USD price near ${i.week}'s end: a person adds it`);
  const base = weekFeeBase(i.indexer, from, to);
  const cap = partOf(base.total, FUND_RATE);
  const db = i.crumbs.db;
  // The order check, the queue's read and the writes in one IMMEDIATE transaction (the second review): two closes at
  // once take turns, so the second sees the first's week and placements and is refused or places only what is left.
  return db
    .transaction((): WeekClose => {
      const last = db.query("SELECT max(starts_at) AS s FROM fund_weeks").get() as { s: number | null };
      if (last.s !== null && from <= last.s)
        throw new WeekRefused(`${i.week} is closed already, or before the last one`);
      const queued = db
        .query(
          `SELECT r.id, r.wallet, r.crumbs, coalesce((SELECT sum(p.crumbs) FROM placements p WHERE p.redemption = r.id),
           0) AS placed FROM redemptions r WHERE r.requested_at < ? ORDER BY r.id`,
        )
        .all(to) as Queued[];
      const { placed, used } = place(queued, cap, (crumbs) => voucherLamportsOf(crumbs, price.price, price.exponent));
      db.run(
        `INSERT INTO fund_weeks (week, starts_at, ends_at, fee_base, cap, used, price, exponent, price_time, price_rule,
         as_of_slot, closed_at, placed, left_out) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ...[i.week, from, to, base.total.toString(), cap.toString(), used.toString(), price.price.toString()],
          ...[price.exponent, Number(price.publishTime), price.rule, i.asOf.slot.toString(), i.now, placed.length],
          JSON.stringify(base.leftOut),
        ],
      );
      for (const p of placed)
        db.run("INSERT INTO placements (redemption, week, crumbs, lamports) VALUES (?, ?, ?, ?)", [
          ...[p.id, i.week, p.crumbs, p.lamports.toString()],
        ]);
      const thisWeek = new Map(placed.map((p) => [p.id, p.crumbs]));
      const waiting = queued.filter((q) => q.placed + (thisWeek.get(q.id) ?? 0) < q.crumbs).length;
      return { week: i.week, feeBase: base.total, leftOut: base.leftOut, cap, used, price, placed, waiting };
    })
    .immediate();
}
