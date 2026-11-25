/**
 * Purpose: the openings' labels as a read route (Sprint 31, carried from Sprint 23's review): every opening the file
 *          holds, or only the ones whose account is not closed (`closed=false`), each with its address, opening, id,
 *          opening time, creator, origin and `creator_is_team` as the indexer decided it against the team in use at the
 *          `CampaignOpened` (team-at.ts). The read API reads it to label its live campaigns, so a later team change never
 *          relabels an earlier one; it is not forwarded to the public. Paged by `limit` (1 to 1,000, 500 by default) and
 *          `offset`, in (address, opening) order. Reads only.
 *          Since Sprint 49 (lane qs) each item carries `cake`, what names a kind 19 opening's answers (cake-names.ts),
 *          `null` on every other kind and when the indexer cannot tell, and (the fix round) `house_demo`: `true` for a
 *          kind 19 house demonstration, `false` on every other kind and for any other kind 19, `null` when the indexer
 *          cannot tell (no `CakeCreated` found, or one that does not decode): the read API copies both onto its live
 *          campaigns.
 * Version: 0.2.0 (Sprint 49: `cake`, then `house_demo`; 0.0.1)
 * Sprint:  31 (indexer v3 and the API DTOs); 49 (lane qs)
 */
import type { OpeningLabel } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { cakeItemFields, type CakeItemFields, type Unreadable } from "./cake-names";

/** One opening: the SDK's schema's fields and, since Sprint 49, `cake` (kind 19's names) and `house_demo`. */
export type OpeningItem = OpeningLabel & CakeItemFields;

export type OpeningsQuery = { closed: boolean | null; limit: number; offset: number };

export const OPENINGS_DEFAULT = 500;
export const OPENINGS_MAX = 1_000;

type Row = {
  address: string;
  opening: number;
  id: string;
  opens_at: number;
  creator: string;
  creator_is_team: number;
  origin: string;
  closed: number;
  kind: string;
  metric_account: string;
};

/** One page of the openings and how many match. */
export function openingsPage(
  store: Store,
  q: OpeningsQuery,
  onUnreadable?: (u: Unreadable) => void,
): { total: number; items: OpeningItem[] } {
  const where = q.closed === null ? "1 = 1" : `closed = ${q.closed ? 1 : 0}`;
  const { n } = store.db.query(`SELECT count(*) AS n FROM campaigns WHERE ${where}`).get() as { n: number };
  const rows = store.db
    .query(
      `SELECT address, opening, id, opens_at, creator, creator_is_team, origin, closed, kind, metric_account
       FROM campaigns WHERE ${where} ORDER BY address, opening LIMIT ? OFFSET ?`,
    )
    .all(q.limit, q.offset) as Row[];
  return {
    total: n,
    items: rows.map((r) => ({
      ...{ campaign: r.address, opening: r.opening, id: r.id, opens_at: String(r.opens_at), creator: r.creator },
      ...{ creator_is_team: r.creator_is_team === 1, origin: r.origin, closed: r.closed === 1 },
      ...cakeItemFields(store, r, onUnreadable),
    })),
  };
}
