/**
 * Purpose: the projections of one campaign address (TP §4; Sprint 08), rebuilt whole from its stored events each time
 *          one of them lands, so a transaction read late or again for a gap changes nothing but the missing rows.
 *          The address's events in chain order (slot, then the listing's place, then the keys) are split into
 *          openings at each `CampaignOpened` (a closed campaign's address can carry a new one); each opening's
 *          events, in `seq` order, give its `campaigns` row (campaign-row.ts), its `entries` (project-entries.ts: each
 *          join with its flags and who made it), its `settlements` (`EntrySettled` to a baker, `CreatorShareSettled` to
 *          the creator and a co-creator, `PrizeSettled` to whoever opened it, `SponsorPrizeSettled` to a sponsor), its
 *          `sponsor_prizes` (what a settlement returned split into the pot part and Brot's part, Sprint 33) and its Crumbs
 *          inputs (crumbs-inputs.ts). `gapIn` says whether an opening's `seq` is not contiguous from 0, which makes the
 *          ingest refetch the address's signatures. Since Sprint 46, the Crumbs cutoff (`netFrom`, crumbs-net.ts).
 * Version: 0.2.2 (Sprint 46: the cutoff; 0.2.1, Sprint 33: the split return; 0.2.0, Sprint 31: the v5 rows)
 * Sprint:  08 (indexer, API, relay and points); 23; 31 (indexer v3); 33; 46
 */
import { SettleMode, type DecodedEvent } from "@brot/sdk/read";

import { campaignRow } from "./campaign-row";
import { partsOfRow, splitReturned } from "./campaign-row-v5";
import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import { crumbsInputs } from "./crumbs-inputs";
import type { Store } from "./db/store";
import { entryRows, type Placed, type Row } from "./project-entries";
import { configTimeline, keysBefore } from "./team-at";

const seqOf = (event: DecodedEvent) => (event.data as { seq?: bigint }).seq ?? -1n;
const TABLES = ["campaigns", "entries", "settlements", "sponsor_prizes", "crumbs_inputs"] as const;

/** An INSERT naming its columns, bound by name, so a row's key order never matters. */
export function inserter(store: Store, table: string) {
  const cache = new Map<string, ReturnType<Store["db"]["prepare"]>>();
  return (row: Row) => {
    const columns = Object.keys(row);
    const sql = `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((c) => `$${c}`).join(", ")})`;
    const statement = cache.get(sql) ?? cache.set(sql, store.db.prepare(sql)).get(sql)!;
    statement.run(row as never);
  };
}

/** The address's events grouped by opening (0 for events before any opening: a gap), each group in `seq` order. */
function openingsOf(store: Store, address: string): Map<number, Placed[]> {
  const rows = store.db
    .query(`SELECT ${STORED_EVENT}, ord FROM events WHERE campaign = ? ORDER BY slot, ord, ix_index, inner_index`)
    .all(address) as (StoredEvent & { ord: number })[];
  const mark = store.db.prepare(
    "UPDATE events SET opening = ? WHERE signature = ? AND ix_index = ? AND inner_index = ?",
  );
  const openings = new Map<number, Placed[]>();
  let opening = 0;
  for (const row of rows) {
    const event = revive(row);
    if (event.name === "CampaignOpened") opening += 1;
    mark.run(opening, row.signature, row.ix_index, row.inner_index);
    const placed: Placed = { event, place: [row.slot, row.ord, row.ix_index, row.inner_index] };
    (openings.get(opening) ?? openings.set(opening, []).get(opening)!).push(placed);
  }
  const by = (a: Placed, b: Placed) => (seqOf(a.event) < seqOf(b.event) ? -1 : seqOf(a.event) > seqOf(b.event) ? 1 : 0);
  for (const list of openings.values()) list.sort(by);
  return openings;
}

/** The settlement rows one event gives (none for most). */
function settlementRows(event: DecodedEvent, base: Row): Row[] {
  switch (event.name) {
    case "EntrySettled": {
      const d = event.data;
      const extra = { turbo_amount: d.turboAmount.toString(), voucher_to_fee: d.voucherToFee.toString() };
      const mode = SettleMode[d.settleMode];
      return [{ ...base, recipient: d.baker, role: "baker", paid: d.amount.toString(), mode, ...extra }];
    }
    case "CreatorShareSettled": {
      const d = event.data;
      const rows: Row[] = [{ ...base, recipient: d.creator, role: "creator", paid: d.amount.toString(), mode: null }];
      if (d.coCreatorAmount > 0n)
        rows.push({
          ...base,
          recipient: d.coCreator,
          role: "co_creator",
          paid: d.coCreatorAmount.toString(),
          mode: null,
        });
      return rows;
    }
    case "PrizeSettled": {
      const d = event.data;
      const paid = (d.prizeReturned + d.openingFeeReturned).toString();
      return [{ ...base, recipient: d.recipient, role: "opener", paid, mode: null }];
    }
    case "SponsorPrizeSettled":
      return [
        {
          ...base,
          recipient: event.data.sponsor,
          role: "sponsor",
          paid: event.data.prizeReturned.toString(),
          mode: null,
        },
      ];
    default:
      return [];
  }
}

/** The opening's added prizes, each with what its settlement returned. */
function sponsorPrizeRows(address: string, opening: number, events: readonly Placed[]): Row[] {
  const rows = new Map<string, Row>();
  for (const { event } of events) {
    if (event.name === "SponsorPrizeAdded") {
      const d = event.data;
      rows.set(d.sponsor, {
        ...{ campaign: address, opening, sponsor: d.sponsor, is_creator: d.isCreator ? 1 : 0, usd: d.usd.toString() },
        ...{
          paid: d.paid.toString(),
          prize_lamports: d.prizeLamports.toString(),
          brot_lamports: d.brotLamports.toString(),
          brot_returned: "0",
        },
        ...{ price: d.price.toString(), exponent: d.exponent, publish_time: Number(d.publishTime) },
        ...{ added_slot: Number(event.slot), added_time: event.blockTime === null ? null : Number(event.blockTime) },
        ...{ signature: event.key.signature, settled: 0, prize_returned: "0", rent_returned: "0", settled_slot: null },
      });
    } else if (event.name === "SponsorPrizeSettled") {
      const row = rows.get(event.data.sponsor);
      if (!row) continue; // its add is in a gap: refetched first
      const back = splitReturned(partsOfRow(row), event.data.prizeReturned);
      Object.assign(row, {
        ...{ settled: 1, prize_returned: back.pot.toString(), brot_returned: back.brot.toString() },
        ...{ rent_returned: event.data.rentReturned.toString(), settled_slot: Number(event.slot) },
      });
    }
  }
  return [...rows.values()];
}

/**
 * Rewrites every row the address's events project to. Runs inside the caller's transaction. An opening's rank and
 * listing are the ranking's (ranking.ts), written after the refresh: kept as they were, so a reader between two
 * signatures never sees a ranked campaign lose its place.
 */
export function projectAddress(store: Store, address: string, netFrom: number | null = null): void {
  const openings = openingsOf(store, address);
  const ranked = new Map(
    (
      store.db.query("SELECT opening, rank, listed FROM campaigns WHERE address = ?").all(address) as {
        opening: number;
        rank: number | null;
        listed: number | null;
      }[]
    ).map((r) => [r.opening, r] as const),
  );
  for (const table of TABLES)
    store.db.run(`DELETE FROM ${table} WHERE ${table === "campaigns" ? "address" : "campaign"} = ?`, [address]);
  const [campaign, entry, settlement, prize, crumbs] = TABLES.map((t) => inserter(store, t));
  const timeline = configTimeline(store);
  for (const [opening, events] of openings) {
    const opened = events[0]?.event.name === "CampaignOpened" ? events[0] : null;
    const team = opened ? keysBefore(timeline, opened.place).team : [];
    const row = campaignRow(
      address,
      opening,
      events.map((p) => p.event),
      team,
    );
    if (row) campaign({ ...row, rank: ranked.get(opening)?.rank ?? null, listed: ranked.get(opening)?.listed ?? null });
    const base = (event: DecodedEvent): Row => ({
      signature: event.key.signature,
      ix_index: Number(event.key.ixIndex),
      inner_index: Number(event.key.innerIndex),
      campaign: address,
      opening,
      seq: Number(seqOf(event)),
      slot: Number(event.slot),
      block_time: event.blockTime === null ? null : Number(event.blockTime),
    });
    const entries = entryRows(row, events, timeline, base);
    for (const e of entries) entry(e);
    for (const { event } of events) for (const s of settlementRows(event, base(event))) settlement(s);
    for (const p of sponsorPrizeRows(address, opening, events)) prize(p);
    for (const c of crumbsInputs(row, entries, events, netFrom)) crumbs(c);
  }
}

/** Whether an opening of the address misses an event: its `seq`s are not 0, 1, 2…, or it has no `CampaignOpened`. */
export function gapIn(store: Store, address: string): boolean {
  const rows = store.db
    .query("SELECT opening, seq, name FROM events WHERE campaign = ? ORDER BY opening, seq")
    .all(address) as { opening: number; seq: number; name: string }[];
  let opening = -1;
  let next = 0;
  for (const row of rows) {
    if (row.opening !== opening) {
      if (row.opening === 0 || row.name !== "CampaignOpened") return true;
      opening = row.opening;
      next = 0;
    }
    if (row.seq !== next) return true;
    next += 1;
  }
  return false;
}
