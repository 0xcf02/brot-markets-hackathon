/**
 * Purpose: the indexer file every statement reads (Sprint 32; V5-PROGRAM-SPEC 1.0 §9.3, §9.4; K-05: the statements are
 *          registered exceptions that read finalized rows only): opened read-only (a file of another program or schema
 *          refused, services/indexer/src/db/store.ts), and refused as incomplete, as Sprint 14's referral refuses it
 *          (services/indexer/src/referral/earned.ts), when a transaction is still pending or skipped or a campaign has
 *          a gap in its events: either could hide a join, a fee or a cancel that changes who is owed what. What a
 *          statement is as of: the indexer's slot and its chain time (the last event's block time, `freshness`), which
 *          closes a month or a week once it reaches the end. And the config's price limits a valuation uses
 *          (`entry_price_max_age`, `max_price_conf_bps`): the last `ConfigChanged` the indexer holds, which carries the
 *          whole config after each change (spec 1.0 §6), so no RPC is read. For one wallet's own Crumbs read, only that
 *          wallet's campaigns are checked for a gap (`walletAsOf`): what is still pending is newer than what it counts.
 *          Reads only.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { Database } from "bun:sqlite";

import { freshness } from "../../../indexer/src/api/queries";
import { revive, STORED_EVENT, type StoredEvent } from "../../../indexer/src/codec";
import { openStore, type Store as IndexerStore } from "../../../indexer/src/db/store";
import { gapIn } from "../../../indexer/src/project";
import { paramsFromConfig, type ValuationParams } from "../prices/valuation";

export type IndexerFile = IndexerStore;
export type AsOf = { slot: bigint; chainTime: number };

/** The indexer's file is not complete enough to compute a statement from. */
export class NotComplete extends Error {
  override name = "NotComplete";
}

/** The indexer's file at `path`, read-only; refused when it is not the indexer's file of this program. */
export const openIndexer = (path: string): IndexerFile => openStore(path, { readonly: true });

const count = (db: Database, sql: string) => (db.query(sql).get() as { n: number }).n;

/** What the file is as of, after the completeness checks; throws `NotComplete` otherwise. */
export function asOfIndexer(indexer: IndexerFile): AsOf {
  const stuck = count(indexer.db, "SELECT count(*) AS n FROM signatures WHERE state IN ('pending', 'skipped')");
  if (stuck > 0) throw new NotComplete(`${stuck} transaction(s) the indexer has not read: wait, or rebuild it`);
  const addresses = indexer.db.query("SELECT DISTINCT campaign FROM events WHERE campaign IS NOT NULL").all() as {
    campaign: string;
  }[];
  const gaps = addresses.filter((a) => gapIn(indexer, a.campaign)).length;
  if (gaps > 0) throw new NotComplete(`${gaps} campaign(s) with a gap in their events: wait, or rebuild the indexer`);
  return freshOf(indexer);
}

function freshOf(indexer: IndexerFile): AsOf {
  const f = freshness(indexer);
  if (f.chain_time === null) throw new NotComplete("the indexer holds no event yet");
  return { slot: BigInt(f.as_of_slot), chainTime: Number(f.chain_time) };
}

/**
 * What one wallet's Crumbs are as of, for its own read (crumbs/routes.ts): only the campaigns of its Crumbs inputs
 * are checked for a gap, and a transaction still pending is newer than anything counted, so the balance is as of the
 * file's last complete place; throws `NotComplete` when one of those campaigns has a gap.
 */
export function walletAsOf(indexer: IndexerFile, wallet: string): AsOf {
  const mine = indexer.db.query("SELECT DISTINCT campaign FROM crumbs_inputs WHERE baker = ?").all(wallet) as {
    campaign: string;
  }[];
  if (mine.some((c) => gapIn(indexer, c.campaign))) throw new NotComplete("a campaign of this wallet has a gap");
  return freshOf(indexer);
}

/** The config's price limits, from the last `ConfigChanged` at or before the statement's slot. */
export function priceLimitsOf(indexer: IndexerFile, asOf: AsOf): ValuationParams {
  const row = indexer.db
    .query(
      `SELECT ${STORED_EVENT} FROM events WHERE name = 'ConfigChanged' AND slot <= ?
       ORDER BY slot DESC, ord DESC, ix_index DESC, inner_index DESC LIMIT 1`,
    )
    .get(Number(asOf.slot)) as StoredEvent | null;
  if (row === null) throw new NotComplete("no ConfigChanged in the indexer: the config's price limits are unknown");
  const event = revive(row);
  if (event.name !== "ConfigChanged") throw new NotComplete("the indexer's ConfigChanged row does not decode as one");
  return paramsFromConfig(event.data.params);
}
