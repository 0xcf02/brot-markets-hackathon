/**
 * Purpose: the closed campaigns as a read route (`/api/v1/closed-campaigns`; 2026-11-12): every opening whose account
 *          `close_campaign` deleted, paid or voided, newest close first, with what a card and a page need once the chain
 *          no longer holds the account: the terms that write its sentence (kind, direction, feed, target, the target's
 *          price exponent, the metric account, the currency), the result (YES, NO or Void and why), the pot by side,
 *          the prize, how many bakers entered, what was paid out in all and to bakers, how it was settled (a split, or a
 *          refund: one side only, or nobody entered; 2026-11-13), and its dates (opened, entries
 *          close, deadline, closed). The indexer is the one source: settlement closes each `Entry` and the close removes
 *          the `Campaign`, so only the events still hold them. `?campaign=` (and `?opening=`) narrow it to one address,
 *          which the campaign page uses for a closed id; an address reused after a close has one item per opening.
 *          Paged by `limit` (1 to 100, 100 by default) and `offset`. Reads only; adds to TP §6, changes nothing in it.
 *          Since Sprint 48 (lane qs), `house_demo`: a kind 19 opening whose Cake is a house demonstration (section
 *          7.9, cakes.ts), so the site keeps a closed demonstration off its win surfaces; since Sprint 54 a house opening of kinds 9 to 18 too; false on every other;
 *          since its second fix round `null` when the indexer cannot tell (no `CakeCreated` found for the opening).
 *          The shared-win route (`/api/v1/wins/:key`, shared-win.ts) embeds one item, so it carries the field too.
 *          Since Sprint 49, `cake`: what names a kind 19 opening's answers (its format, its subjects by group,
 *          `order_desc`, the line and its unit, the epochs; cake-names.ts), `null` on every other kind and when the
 *          indexer cannot tell; the shared win's `campaign` carries it too. An item whose Cake event does not decode
 *          says `null` for `cake` and `house_demo` and the page still answers (the fix round, red team M1).
 * Version: 0.4.1 (Sprint 49's fix round: an unreadable Cake nulls its item; 0.4.0, Sprint 49: `cake`; 0.3.0, Sprint
 *          48: `house_demo`; 0.2.0, 2026-11-13: `settle_mode`)
 * Sprint:  08 (indexer, API, relay and points), the closed campaigns' history; 48 (lane qs); 49 (lane qs)
 *
 * The target's price exponent is not a `campaigns` column (the row keeps the opening price's, which is another
 * feed's): it is read from the opening's own `CampaignOpened` event, so no schema change and no rebuild.
 */
import type { ClosedCampaign } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { cakeItemFields, type CakeItemFields, type Unreadable } from "./cake-names";
import { freshness } from "./queries";
import { addressOf, Refusal, whole } from "./refusal";

export const CLOSED_PARAMS = ["campaign", "opening", "limit", "offset"] as const;
export const CLOSED_DEFAULT = 100;
export const CLOSED_MAX = 100;

type Row = {
  address: string;
  opening: number;
  id: string;
  kind: string;
  direction: string;
  feed_id: string;
  metric_account: string;
  target: string;
  creator: string;
  creator_is_team: number;
  origin: string;
  currency: string;
  outcome: string;
  void_reason: string | null;
  settle_mode: string | null;
  cancelled: number;
  pool_yes: string;
  pool_no: string;
  prize_lamports: string;
  sponsor_prize_lamports: string;
  fee_bps: number;
  one_sided_fee_bps: number;
  creator_share_bps: number;
  opens_at: number;
  entries_close_at: number;
  deadline_at: number;
  review_ends_at: number | null;
  price_exponent: number | null;
  entries_count: number;
  closed_slot: number | null;
  closed_at: number | null;
};

const CLOSED_EVENT =
  "FROM events x WHERE x.campaign = c.address AND x.opening = c.opening AND x.name = 'CampaignClosed'";
const COLUMNS = `c.address, c.opening, c.id, c.kind, c.direction, c.feed_id, c.metric_account, c.target, c.creator,
  c.creator_is_team, c.origin, c.currency, c.outcome, c.void_reason, c.settle_mode, c.cancelled, c.pool_yes, c.pool_no,
  c.prize_lamports, c.sponsor_prize_lamports, c.fee_bps, c.one_sided_fee_bps, c.creator_share_bps, c.opens_at,
  c.entries_close_at, c.deadline_at, c.review_ends_at,
  (SELECT json_extract(o.data, '$.priceExponent') FROM events o
     WHERE o.campaign = c.address AND o.opening = c.opening AND o.name = 'CampaignOpened') AS price_exponent,
  (SELECT count(DISTINCT e.baker) FROM entries e WHERE e.campaign = c.address AND e.opening = c.opening) AS entries_count,
  (SELECT max(x.slot) ${CLOSED_EVENT}) AS closed_slot,
  (SELECT x.block_time ${CLOSED_EVENT} ORDER BY x.slot DESC LIMIT 1) AS closed_at`;

export type ClosedQuery = { campaign: string | null; opening: number | null; limit: number; offset: number };
/**
 * One closed opening: the SDK's schema's fields and, since Sprint 48, `house_demo` (whether it is a kind 19 house
 * demonstration, `null` when the indexer cannot tell) and, since Sprint 49, `cake` (kind 19's names; cake-names.ts).
 */
export type ClosedItem = ClosedCampaign & CakeItemFields;

/** What was paid per (address, opening): in all, and to bakers; sums in bigint, since a USDC or SOL total is a string. */
function paidOf(store: Store, addresses: readonly string[]): Map<string, { all: bigint; bakers: bigint }> {
  const out = new Map<string, { all: bigint; bakers: bigint }>();
  if (addresses.length === 0) return out;
  const marks = addresses.map(() => "?").join(", ");
  const rows = store.db
    .query(`SELECT campaign, opening, role, paid FROM settlements WHERE campaign IN (${marks})`)
    .all(...addresses) as { campaign: string; opening: number; role: string; paid: string }[];
  for (const r of rows) {
    const sum = out.get(`${r.campaign}#${r.opening}`) ?? { all: 0n, bakers: 0n };
    sum.all += BigInt(r.paid);
    if (r.role === "baker") sum.bakers += BigInt(r.paid);
    out.set(`${r.campaign}#${r.opening}`, sum);
  }
  return out;
}

const time = (t: number | null) => (t === null ? null : String(t));
/** The settle modes a finalized opening records; `Unset` (never finalized) and anything else are null. */
const SETTLED = ["Split", "OneSided", "Refund"] as const;

/** One page of the closed openings, newest close first, and how many match. */
export function closedPage(
  store: Store,
  q: ClosedQuery,
  onUnreadable?: (u: Unreadable) => void,
): { total: number; items: ClosedItem[] } {
  const where = ["c.closed = 1", "c.outcome != 'Unresolved'"];
  const args: (string | number)[] = [];
  if (q.campaign !== null) (where.push("c.address = ?"), args.push(q.campaign));
  if (q.opening !== null) (where.push("c.opening = ?"), args.push(q.opening));
  const clause = where.join(" AND ");
  const { n } = store.db.query(`SELECT count(*) AS n FROM campaigns c WHERE ${clause}`).get(...args) as { n: number };
  const rows = store.db
    .query(
      `SELECT ${COLUMNS} FROM campaigns c WHERE ${clause}
       ORDER BY closed_slot DESC, c.address, c.opening LIMIT ? OFFSET ?`,
    )
    .all(...args, q.limit, q.offset) as Row[];
  const paid = paidOf(store, [...new Set(rows.map((r) => r.address))]);
  return {
    total: n,
    items: rows.map((r) => {
      const sum = paid.get(`${r.address}#${r.opening}`) ?? { all: 0n, bakers: 0n };
      return {
        ...{ campaign: r.address, opening: r.opening, id: r.id, state: r.outcome === "Void" ? "void" : "paid" },
        ...{ kind: r.kind, direction: r.direction, feed_id: r.feed_id, metric_account: r.metric_account },
        ...{ target: r.target, price_exponent: r.price_exponent ?? 0, currency: r.currency, origin: r.origin },
        ...{ creator: r.creator, creator_is_team: r.creator_is_team === 1 },
        // A resolved YES or NO stores `None`; only a void has a reason to show.
        ...{ outcome: r.outcome, void_reason: r.outcome === "Void" ? r.void_reason : null },
        ...{ settle_mode: SETTLED.find((m) => m === r.settle_mode) ?? null, cancelled: r.cancelled === 1 },
        ...{ pool_yes: r.pool_yes, pool_no: r.pool_no, prize_lamports: r.prize_lamports },
        ...{ sponsor_prize_lamports: r.sponsor_prize_lamports, entries_count: r.entries_count },
        ...{ paid_total: sum.all.toString(), paid_bakers: sum.bakers.toString() },
        ...{ fee_bps: r.fee_bps, one_sided_fee_bps: r.one_sided_fee_bps, creator_share_bps: r.creator_share_bps },
        ...{ opens_at: String(r.opens_at), entries_close_at: String(r.entries_close_at) },
        ...{ deadline_at: String(r.deadline_at), review_ends_at: time(r.review_ends_at) },
        ...{ closed_at: time(r.closed_at), closed_slot: String(r.closed_slot ?? 0) },
        ...cakeItemFields(store, r, onUnreadable),
      } as ClosedItem;
    }),
  };
}

/** The route's answer: `?campaign=` and `?opening=` (which needs a campaign), `limit` and `offset`. */
export function closedAnswer(store: Store, q: Map<string, string>, onUnreadable?: (u: Unreadable) => void) {
  const campaign = q.has("campaign") ? addressOf(q.get("campaign")!) : null;
  const opening = whole(q.get("opening"), "opening", 1, 1_000_000) ?? null;
  if (opening !== null && campaign === null) throw new Refusal(400, "bad_parameter", "opening needs a campaign");
  const limit = whole(q.get("limit"), "limit", 1, CLOSED_MAX) ?? CLOSED_DEFAULT;
  const offset = whole(q.get("offset"), "offset", 0, 100_000_000) ?? 0;
  const page = closedPage(store, { campaign, opening, limit, offset }, onUnreadable);
  return { ...freshness(store), total: page.total, offset, limit, items: page.items };
}
