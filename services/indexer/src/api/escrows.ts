/**
 * Purpose: the indexer's USDC answers (Sprint 37 lane s37a; V5-PROGRAM-SPEC 1.0.10 §5.13; Sprint 29b's open item 2):
 *          one opening's token payouts (`/api/v1/campaigns/:address/payouts`: each part with its role, recipient,
 *          units, and where it went: the recipient's ATA, its escrow, or held back as reserved), one wallet's escrows
 *          (`/api/v1/wallets/:address/escrows`) and every escrow that still owes units (`/api/v1/escrows`, the keeper's
 *          hint for its releases). An escrow's units owed are those moved into it since its last release, in chain
 *          order (the listing's place, then the instruction): a released escrow can be created again by a later
 *          payout. Amounts are token units of the mint each row names. Public chain facts only; reads only.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import type { Store } from "../db/store";
import { time } from "./queries";

export type Paging = { limit: number; offset: number };

/** An opening's currency as its `CampaignOpened` stored it (`Sol` or `Usdc`): what every amount of it is counted in. */
export const currencyOf = (store: Store, campaign: string, opening: number): string =>
  (
    store.db.query("SELECT currency FROM campaigns WHERE address = ? AND opening = ?").get(campaign, opening) as {
      currency: string;
    } | null
  )?.currency ?? "Sol";

type PayoutRow = {
  seq: number;
  role: string;
  recipient: string;
  mint: string | null;
  amount: string;
  destination: string;
  token_account: string | null;
  slot: number;
  signature: string;
  block_time: number | null;
};

/** One opening's token payouts in the campaign's order (`seq`, then the role), paged by offset. */
export function campaignPayouts(store: Store, campaign: string, opening: number, page: Paging) {
  const rows = store.db
    .query(
      `SELECT e.seq, t.role, t.recipient, t.mint, t.amount, t.destination, t.token_account, t.slot, t.signature,
         t.block_time
       FROM token_payouts t JOIN events e
         ON e.signature = t.signature AND e.ix_index = t.ix_index AND e.inner_index = t.inner_index
       WHERE e.campaign = ? AND e.opening = ? ORDER BY e.seq, t.role LIMIT ? OFFSET ?`,
    )
    .all(campaign, opening, page.limit, page.offset) as PayoutRow[];
  return rows.map((r) => ({
    ...{ seq: String(r.seq), role: r.role, recipient: r.recipient, mint: r.mint, amount: r.amount },
    ...{ destination: r.destination, token_account: r.token_account, slot: String(r.slot), signature: r.signature },
    block_time: time(r.block_time),
  }));
}

type Move = { escrow: string; source: string; recipient: string; mint: string; amount: string; slot: number };
type Placed = Move & { ord: number; ix_index: number; inner_index: number; kind: "move" | "release" };

/** Every escrow among `where` (a SQL condition on `recipient`, or none), with what it still owes. */
function escrowsWhere(store: Store, where: string, args: string[]) {
  const moves = store.db
    .query(
      `SELECT token_account AS escrow, source, recipient, mint, amount, slot, ord, ix_index, inner_index, 'move' AS kind
       FROM token_payouts WHERE destination = 'escrow' ${where}`,
    )
    .all(...args) as Placed[];
  const releases = store.db
    .query(
      `SELECT escrow, source, recipient, mint, amount, slot, ord, ix_index, inner_index, 'release' AS kind
       FROM escrow_releases WHERE 1 = 1 ${where}`,
    )
    .all(...args) as Placed[];
  const all = [...moves, ...releases].sort(
    (a, b) => a.ord - b.ord || a.ix_index - b.ix_index || a.inner_index - b.inner_index,
  );
  const by = new Map<string, { escrow: Move; owed: bigint; released: bigint; releases: number; last: number }>();
  for (const p of all) {
    const e = by.get(p.escrow) ?? { escrow: p, owed: 0n, released: 0n, releases: 0, last: p.slot };
    by.set(p.escrow, e);
    e.last = p.slot;
    if (p.kind === "move") e.owed += BigInt(p.amount);
    else Object.assign(e, { owed: 0n, released: e.released + BigInt(p.amount), releases: e.releases + 1 });
  }
  return [...by.values()]
    .sort((a, b) => b.last - a.last || (a.escrow.escrow < b.escrow.escrow ? -1 : 1))
    .map(({ escrow: m, owed, released, releases, last }) => ({
      ...{ escrow: m.escrow, source: m.source, recipient: m.recipient, mint: m.mint },
      ...{ owed: owed.toString(), released: released.toString(), releases, last_slot: String(last) },
    }));
}

/** One wallet's escrows, owed or released, newest first. */
export const walletEscrows = (store: Store, wallet: string, page: Paging) =>
  escrowsWhere(store, "AND recipient = ?", [wallet]).slice(page.offset, page.offset + page.limit);

/** Every escrow that still owes units, newest first: the keeper's releases to try. */
export const owedEscrows = (store: Store, page: Paging) =>
  escrowsWhere(store, "", [])
    .filter((e) => e.owed !== "0")
    .slice(page.offset, page.offset + page.limit);
