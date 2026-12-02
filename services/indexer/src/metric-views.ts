/**
 * Purpose: house demonstrations out of every beta and pitch metric (QUESTION-FORMATS-SPEC 1.0.3 section 7.9, rule 6;
 *          Sprint 47's fix round, coordinator M5) [ORCH 2026-11-24, decision 25]: before the KPIs, the partner report
 *          or the team's metrics are computed, a temporary table on the store's connection holds every opening that is
 *          a house demonstration (a kind 19 opening whose Cake carries the house flag, cakes.ts, or, since Sprint 54, a house opening of
 *          kind 9 to 18, demo-kinds.ts), and four temporary
 *          views give `campaigns`, `entries`, `settlements` and `events` without them; the metrics read the views. The
 *          main tables are never touched (temporary objects live on the connection only), so the ingest and every
 *          other route see everything. Brot's books (the pending fees, the team panel) keep the demonstrations: they
 *          are money owed and facts, not metrics [PROP].
 * Version: 0.2.0 (Sprint 54: kinds 9 to 18)
 * Sprint:  47 (lane qs: the fix round); 54
 */
import { isHouseDemoOpening } from "./cakes";
import { DEMO_KIND_NAMES } from "./demo-kinds";
import type { Store } from "./db/store";

const VIEWS = [
  `CREATE TEMP TABLE IF NOT EXISTS house_demos (address TEXT NOT NULL, opening INTEGER NOT NULL)`,
  `CREATE TEMP VIEW IF NOT EXISTS metric_campaigns AS SELECT * FROM main.campaigns c WHERE NOT EXISTS
     (SELECT 1 FROM temp.house_demos h WHERE h.address = c.address AND h.opening = c.opening)`,
  `CREATE TEMP VIEW IF NOT EXISTS metric_entries AS SELECT * FROM main.entries x WHERE NOT EXISTS
     (SELECT 1 FROM temp.house_demos h WHERE h.address = x.campaign AND h.opening = x.opening)`,
  `CREATE TEMP VIEW IF NOT EXISTS metric_settlements AS SELECT * FROM main.settlements x WHERE NOT EXISTS
     (SELECT 1 FROM temp.house_demos h WHERE h.address = x.campaign AND h.opening = x.opening)`,
  `CREATE TEMP VIEW IF NOT EXISTS metric_events AS SELECT * FROM main.events x WHERE x.campaign IS NULL OR NOT EXISTS
     (SELECT 1 FROM temp.house_demos h WHERE h.address = x.campaign AND h.opening = x.opening)`,
];

/** Refreshes the demonstrations' table and makes sure the views exist; the number of demonstrations. */
export function refreshMetricViews(store: Store): number {
  for (const sql of VIEWS) store.db.exec(sql);
  // kind 19 (its Cake's flag) and kinds 9 to 18 (a house opening is one, Sprint 54)
  const kinds = ["CakeAnswer", ...DEMO_KIND_NAMES].map((k) => `'${k}'`).join(", ");
  const kind19 = store.db.query(`SELECT address, opening FROM main.campaigns WHERE kind IN (${kinds})`).all() as {
    address: string;
    opening: number;
  }[];
  const demos = kind19.filter((r) => isHouseDemoOpening(store, r.address, r.opening));
  store.db.exec("DELETE FROM temp.house_demos");
  const add = store.db.prepare("INSERT INTO temp.house_demos (address, opening) VALUES (?, ?)");
  for (const d of demos) add.run(d.address, d.opening);
  return demos.length;
}
