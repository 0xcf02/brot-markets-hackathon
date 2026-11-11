/**
 * Purpose: filling the price ledger's gaps from Hermes (V5-PROGRAM-SPEC 1.0 §9.2; Sprint 31, wired in the fix round):
 *          the chain cannot give back an account's past bytes, but Pyth's price service keeps its history, so for each
 *          time from `from` to `to` by `step` seconds that no recorded row covers (none within `step` of it), one call to
 *          the source's `at` (sources.ts: `/v2/updates/price/<time>`, the key from the environment) and the row it gives
 *          stored as the recorder stores one (`source: hermes`, once per publish time). A time Hermes has nothing for is
 *          reported as missing; the first failure stops the run (by its name only), so a refused key is not retried
 *          a thousand times. At most `maxCalls` calls per run. Built to Hermes's documentation and tested on a fake
 *          fetch only: never run live with a key in this sprint.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the price ledger)
 */
import type { Store } from "../store";
import { failureName, storePrice } from "./recorder";
import type { PriceSource } from "./sources";

export type BackfillReport = {
  asked: number;
  written: number;
  covered: number;
  missing: number[];
  failed: string | null;
};

const covered = (prices: Store, t: number, step: number) =>
  prices.db.query("SELECT 1 FROM sol_usd WHERE publish_time BETWEEN ? AND ? LIMIT 1").get(t - step, t + step) !== null;

export async function backfillPrices(
  prices: Store,
  source: PriceSource,
  o: { from: number; to: number; step: number; maxCalls?: number; now?: () => number },
): Promise<BackfillReport> {
  if (!source.at) throw new RangeError(`the ${source.name} source keeps no history`);
  if (!Number.isInteger(o.step) || o.step < 1 || o.step > 120) throw new RangeError("a step of 1 to 120 seconds");
  if (!Number.isInteger(o.from) || !Number.isInteger(o.to) || o.to < o.from) throw new RangeError("a range from..to");
  const maxCalls = o.maxCalls ?? 1_440;
  if ((o.to - o.from) / o.step + 1 > maxCalls) throw new RangeError(`more than ${maxCalls} calls: a shorter range`);
  const now = o.now ?? (() => Math.floor(Date.now() / 1_000));
  const report: BackfillReport = { asked: 0, written: 0, covered: 0, missing: [], failed: null };
  for (let t = o.from; t <= o.to; t += o.step) {
    if (covered(prices, t, o.step)) {
      report.covered += 1;
      continue;
    }
    report.asked += 1;
    try {
      const row = await source.at(BigInt(t));
      if (row === null) report.missing.push(t);
      else if (storePrice(prices, row, now())) report.written += 1;
    } catch (caught) {
      report.failed = failureName(caught);
      break;
    }
  }
  return report;
}
