/**
 * Purpose: closing one week of the Crumbs fund (V5-PROGRAM-SPEC 1.0 §9.3: "issued in weekly batches by the voucher
 *          authority, from a fund of at most 10% of the week's fees"; Sprint 32): once the indexer's chain time has
 *          passed the week's end, the week's fee base (each Split collected in it, statements/campaigns.ts) sets its
 *          cap, 10% of it rounded down [FD]; the redemptions queued before the week's end are placed in it oldest first,
 *          each as US$2 per 1,000 Crumbs at the price ledger's SOL/USD nearest the week's end within the config's age,
 *          rounded down to the lamport, while they fit under the cap; the first that does not fit, and every later one,
 *          waits for the next week [PROP: first come, first served]. Written once, in one transaction, never changed
 *          (crumbs/schema.ts). Refused, writing nothing, before the week is over, for a week already closed or earlier
 *          than the last closed one, without a usable price at its end, or with a fee collected in it that does not
 *          match its snapshot: a cap is never guessed. The voucher statement (crumbs/vouchers.ts) then pays what the
 *          placed redemptions are worth. Logs nothing.
 * Version: 0.0.1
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
  cap: bigint;
  used: bigint;
  price: { price: bigint; exponent: number; publishTime: bigint; rule: string };
  placed: Placed[];
  waiting: number;
};

/** The fee base of the Split campaigns whose fee was collected in `[from, to)`; refused when one cannot be counted. */
export function weekFeeBase(indexer: IndexerFile, from: number, to: number): bigint {
  let total = 0n;
  for (const c of campaignsOf(indexer)) {
    if (c.fee === null) continue;
    if (c.fee.at === null) throw new WeekRefused(`${c.address}:${c.opening}: a fee collected with no block time`);
    if (c.fee.at < from || c.fee.at >= to) continue;
    if ("held" in c.fee) throw new WeekRefused(`${c.address}:${c.opening}: ${c.fee.held}`);
    total += c.fee.base;
  }
  return total;
}

/** The voucher lamports of `crumbs` Crumbs at a price: US$2 per 1,000, rounded down. */
export const voucherLamportsOf = (crumbs: number, price: bigint, exponent: number): bigint =>
  lamportsOfUsdMicros((BigInt(crumbs) / BigInt(CRUMBS_PER_VOUCHER)) * VOUCHER_USD_MICROS, price, exponent);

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
  const last = i.crumbs.db.query("SELECT max(starts_at) AS s FROM fund_weeks").get() as { s: number | null };
  if (last.s !== null && from <= last.s) throw new WeekRefused(`${i.week} is closed already, or before the last one`);
  const price = priceNear(i.prices, BigInt(to), i.params);
  if (price === null) throw new WeekRefused(`no usable SOL/USD price near ${i.week}'s end: a person adds it`);
  const feeBase = weekFeeBase(i.indexer, from, to);
  const cap = partOf(feeBase, FUND_RATE);
  const queued = i.crumbs.db
    .query("SELECT id, wallet, crumbs FROM redemptions WHERE week IS NULL AND requested_at < ? ORDER BY id")
    .all(to) as { id: number; wallet: string; crumbs: number }[];
  const placed: Placed[] = [];
  let used = 0n;
  for (const r of queued) {
    const lamports = voucherLamportsOf(r.crumbs, price.price, price.exponent);
    if (used + lamports > cap) break;
    used += lamports;
    placed.push({ ...r, lamports });
  }
  i.crumbs.tx(() => {
    i.crumbs.db.run(
      `INSERT INTO fund_weeks (week, starts_at, ends_at, fee_base, cap, used, price, exponent, price_time, price_rule,
         as_of_slot, closed_at, placed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ...[i.week, from, to, feeBase.toString(), cap.toString(), used.toString(), price.price.toString()],
        ...[price.exponent, Number(price.publishTime), price.rule, i.asOf.slot.toString(), i.now, placed.length],
      ],
    );
    for (const p of placed)
      i.crumbs.db.run("UPDATE redemptions SET week = ?, lamports = ? WHERE id = ? AND week IS NULL", [
        i.week,
        p.lamports.toString(),
        p.id,
      ]);
  });
  return { week: i.week, feeBase, cap, used, price, placed, waiting: queued.length - placed.length };
}
