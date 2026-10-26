/**
 * Purpose: the price ledger filling the Crumbs inputs' PRICE_MISSING joins (V5-PROGRAM-SPEC 1.0 §5.8: "the indexer
 *          fills the value from its price ledger"; Sprint 31): for each row of the indexer's `crumbs_inputs` (a baker's
 *          on-time losing lamports of a Split, with their recorded `usd_micros`), the joins the indexer counted with a
 *          missing price, read back from its `entries` with the same filter (losing side, on time, neither seeder nor
 *          voucher-funded), each valued by valuation.ts's join rule; the row's USD value is then the recorded part plus
 *          the filled part. A row the indexer held, or with a join the price ledger cannot value, is held with the
 *          reason: never valued at zero. Reads the indexer's file (read-only, the caller opens it) and the price ledger.
 *          The Crumbs themselves (1 per US$1) and their balance are Sprint 32's, shown to the owner only. The price
 *          limits are the config's (`params`, valuation.ts's `paramsFromConfig`). Since Sprint 32, one baker's rows
 *          alone, for the owner's own balance (crumbs/accrual.ts); and each missing join's value frozen at its first use
 *          in the price ledger, when it can be written (prices/frozen.ts), so a later price never changes a balance.
 * Version: 0.1.0 (Sprint 32: one baker's rows, frozen values; 0.0.2, the config's price limits)
 * Sprint:  31 (the price ledger); 32
 */
import type { Database } from "bun:sqlite";

import type { Store } from "../store";
import { valueJoinFrozen } from "./frozen";
import type { ValuationParams } from "./valuation";

export type FilledInput = {
  campaign: string;
  opening: number;
  baker: string;
  losingLamports: bigint;
  /** The recorded `usd_micros` plus the price ledger's value of the missing ones; null while held. */
  usdMicros: bigint | null;
  filled: number;
  held: string | null;
};

type InputRow = {
  campaign: string;
  opening: number;
  baker: string;
  losing_side: string;
  losing_lamports: string;
  usd_micros: string;
  missing_joins: number;
  state: string;
  reason: string | null;
};

/** Every Crumbs input of the indexer's file (or `baker`'s only), with its missing prices filled where the ledger can. */
export function fillCrumbsInputs(
  indexer: { db: Database },
  prices: Store,
  params: ValuationParams,
  baker?: string,
): FilledInput[] {
  const rows = (
    baker === undefined
      ? indexer.db.query("SELECT * FROM crumbs_inputs ORDER BY campaign, opening, baker").all()
      : indexer.db.query("SELECT * FROM crumbs_inputs WHERE baker = ? ORDER BY campaign, opening").all(baker)
  ) as InputRow[];
  const missing = indexer.db.prepare(
    `SELECT signature, ix_index, inner_index, amount, block_time FROM entries
     WHERE campaign = ? AND opening = ? AND baker = ? AND side = ?
       AND price_missing = 1 AND late = 0 AND is_seeder = 0 AND is_voucher = 0 ORDER BY seq`,
  );
  return rows.map((r) => {
    const base = {
      campaign: r.campaign,
      opening: r.opening,
      baker: r.baker,
      losingLamports: BigInt(r.losing_lamports),
    };
    if (r.state !== "counted") return { ...base, usdMicros: null, filled: 0, held: r.reason ?? "held by the indexer" };
    const joins = missing.all(r.campaign, r.opening, r.baker, r.losing_side) as MissingRow[];
    if (joins.length !== r.missing_joins)
      return {
        ...base,
        usdMicros: null,
        filled: 0,
        held: `the indexer counted ${r.missing_joins} missing price(s), ${joins.length} found`,
      };
    let usdMicros = BigInt(r.usd_micros);
    for (const j of joins) {
      const v = valueJoinFrozen(
        prices,
        { signature: j.signature, ixIndex: j.ix_index, innerIndex: j.inner_index },
        { lamports: BigInt(j.amount), usdMicros: 0n, priceMissing: true, blockTime: toBig(j.block_time) },
        params,
      );
      if ("held" in v) return { ...base, usdMicros: null, filled: 0, held: v.held };
      usdMicros += v.usdMicros;
    }
    return { ...base, usdMicros, filled: joins.length, held: null };
  });
}

type MissingRow = {
  signature: string;
  ix_index: number;
  inner_index: number;
  amount: string;
  block_time: number | null;
};
const toBig = (t: number | null) => (t === null ? null : BigInt(t));
