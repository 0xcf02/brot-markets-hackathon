/**
 * Purpose: a PRICE_MISSING join's value, frozen at its first use (Sprint 32's review: a price a person or Hermes's
 *          backfill adds later, nearer the join's block time, or a change of the config's price limits, would otherwise
 *          give an already counted join another value, and a band paid, a level granted or a redemption accepted on the
 *          old one could no longer be recomputed): the price ledger keeps one row per join, keyed by the join's event
 *          (signature, instruction, inner instruction), with the value, the rule and the price's publish time that made
 *          it. The first caller that can write the price ledger (a statement command, the Crumbs routes) freezes it; a
 *          read-only caller (a dry run) reads a frozen value or computes one without freezing it. A join the program
 *          valued (`usd_micros` locked at entry) and a held one are never frozen. Never updated or deleted (triggers).
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { Store } from "../store";
import { valueJoin, type Join, type ValuationParams, type Valued } from "./valuation";

export const JOIN_VALUES_SCHEMA: readonly string[] = [
  `CREATE TABLE join_values (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL, usd_micros TEXT NOT NULL,
    rule TEXT NOT NULL, publish_time INTEGER NOT NULL, valued_at INTEGER NOT NULL,
    PRIMARY KEY (signature, ix_index, inner_index))`,
  `CREATE TRIGGER join_values_kept BEFORE UPDATE ON join_values
     BEGIN SELECT RAISE(ABORT, 'a frozen join value never changes'); END`,
  `CREATE TRIGGER join_values_never_deleted BEFORE DELETE ON join_values
     BEGIN SELECT RAISE(ABORT, 'a frozen join value is never deleted'); END`,
];

/** A join's event, as the indexer keys it. */
export type JoinKey = { signature: string; ixIndex: number; innerIndex: number };

/** The join's value: the program's, a frozen one, or the price ledger's (frozen now when the ledger can be written). */
export function valueJoinFrozen(prices: Store, key: JoinKey, join: Join, params: ValuationParams): Valued {
  if (!join.priceMissing) return valueJoin(join, prices, params);
  const read = () =>
    prices.db
      .query("SELECT usd_micros FROM join_values WHERE signature = ? AND ix_index = ? AND inner_index = ?")
      .get(key.signature, key.ixIndex, key.innerIndex) as { usd_micros: string } | null;
  const frozen = read();
  if (frozen !== null) return { usdMicros: BigInt(frozen.usd_micros), from: "frozen" };
  const v = valueJoin(join, prices, params);
  if ("held" in v) return v;
  try {
    prices.db.run(
      `INSERT OR IGNORE INTO join_values (signature, ix_index, inner_index, usd_micros, rule, publish_time, valued_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [key.signature, key.ixIndex, key.innerIndex, v.usdMicros.toString(), v.from, Number(v.at ?? 0n), nowSeconds()],
    );
  } catch (caught) {
    // A read-only price ledger (a dry run): the value is computed, not frozen. Any other failure is told.
    if (caught instanceof Error && /readonly/i.test(caught.message)) return v;
    throw caught;
  }
  const stored = read();
  return stored === null ? v : { usdMicros: BigInt(stored.usd_micros), from: "frozen" };
}

const nowSeconds = () => Math.floor(Date.now() / 1_000);
