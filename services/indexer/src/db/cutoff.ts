/**
 * Purpose: the Crumbs netting's cutoff pinned to the indexer's file (Sprint 46, lane qs, the fix round; diff audit M-2,
 *          coordinator L-5, red team L2), as `stampGenesis` pins the cluster: the first start or rebuild that sets
 *          `INDEXER_CRUMBS_NET_FROM` writes it into `meta` (`crumbs_net_from`), and from then a start whose environment
 *          names another cutoff, or none, is refused, so an environment can never move a past result. A first cutoff at
 *          or before the newest resolution the file holds is refused too: it would re-count questions a baker has
 *          already seen counted gross. Unset and never stamped, nothing is pinned: today's rule everywhere.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 */
import { StoreRefused, type Store } from "./store";

const KEY = "crumbs_net_from";

/** The file's stamped cutoff, Unix seconds; null when none was ever set. */
export const cutoffOf = (store: Store): number | null => {
  const row = store.db.query("SELECT value FROM meta WHERE key = ?").get(KEY) as { value: string } | null;
  return row === null ? null : Number(row.value);
};

/** The newest `resolved_at` among the file's `CampaignResolved` events; null when it holds none. */
export function newestResolution(store: Store): number | null {
  const row = store.db
    .query(
      "SELECT max(CAST(json_extract(data, '$.resolvedAt') AS INTEGER)) AS t FROM events WHERE name = 'CampaignResolved'",
    )
    .get() as { t: number | null };
  return row.t;
}

/** Pins `cutoff` (the environment's, null when unset) to the file, or refuses a start that disagrees with it. */
export function stampCutoff(store: Store, cutoff: number | null): void {
  const stamped = cutoffOf(store);
  if (stamped !== null) {
    if (cutoff !== stamped)
      throw new StoreRefused(
        `the file counts Crumbs net from ${stamped}; INDEXER_CRUMBS_NET_FROM is ${cutoff ?? "unset"}: set it to ${stamped}`,
      );
    return;
  }
  if (cutoff === null) return;
  const newest = newestResolution(store);
  if (newest !== null && cutoff <= newest)
    throw new StoreRefused(
      `INDEXER_CRUMBS_NET_FROM ${cutoff} is at or before a stored resolution (${newest}): it would move a past result`,
    );
  store.db.run("INSERT INTO meta (key, value) VALUES (?, ?)", [KEY, String(cutoff)]);
}
