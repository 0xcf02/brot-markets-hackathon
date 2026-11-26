/**
 * Purpose: the pot openings' two facts as a read route for the read API (`/api/v1/pot-openings?limit=&offset=`; Sprint 51,
 *          lane qs), as `/api/v1/openings` serves the campaigns' labels: every opening of every pot the file holds, in
 *          (pot, opening) order, each with `house_demo` (true, false, or null when the indexer cannot tell: "maybe a
 *          demonstration") and `opener_controls` (the opener can move the question: a subject read from anything but a
 *          Pyth price or the Clock; false when no names are kept). The read API builds from it the same context the
 *          indexer's own `points` table uses (../pot-context.ts), so its leaderboard and the table give each wallet the
 *          same point, a house demonstration earning none on either. Not forwarded to the public; public chain facts
 *          only (no wallet, no amount). Paged by `limit` (1 to 1,000, 500 by default) and `offset`. An older file without
 *          the pots' tables answers an empty page, never a 500.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import type { Store } from "../db/store";
import { potOpeningFacts } from "../pot-context";
import { hasPots } from "./pots";
import { freshness } from "./queries";
import { whole } from "./refusal";

export const POT_OPENINGS_PARAMS = ["limit", "offset"] as const;
export const POT_OPENINGS_DEFAULT = 500;
export const POT_OPENINGS_MAX = 1_000;

export type PotOpeningItem = { pot: string; opening: number; house_demo: boolean | null; opener_controls: boolean };

export function potOpeningsAnswer(store: Store, q: Map<string, string>) {
  const limit = whole(q.get("limit"), "limit", 1, POT_OPENINGS_MAX) ?? POT_OPENINGS_DEFAULT;
  const offset = whole(q.get("offset"), "offset", 0, 100_000_000) ?? 0;
  if (!hasPots(store.db)) return { ...freshness(store), total: 0, offset, limit, items: [] as PotOpeningItem[] };
  const { n } = store.db.query("SELECT count(*) AS n FROM pots").get() as { n: number };
  const items: PotOpeningItem[] = potOpeningFacts(store, { limit, offset }).map((o) => ({
    ...{ pot: o.pot, opening: o.opening, house_demo: o.houseDemo, opener_controls: o.openerControls },
  }));
  return { ...freshness(store), total: n, offset, limit, items };
}
