/**
 * Purpose: the projections of the v5 records that are not a campaign's (V5-PROGRAM-SPEC 1.0 §3.5, §5.2, §5.8, §6;
 *          Sprint 31), each rebuilt whole from its own events, as a campaign is: a creator's Levain credits (`credits`,
 *          from its `CreditsSet` and `CreditsClosed`: the last grant's balances, level, expiry and revision, how many
 *          grants, whether the record is closed and the rent it returned), and a voucher's life (`vouchers`, one
 *          generation per `VoucherLoaded`, since a closed voucher's address can be loaded again: loaded, then spent in
 *          a campaign by `VoucherUsed` or reclaimed after expiry by `VoucherReclaimed`). `subjectOf` names the record an
 *          event belongs to, stored in `events.subject`. A spend or reclaim with no load before it (a gap) writes no
 *          row. Runs inside the ingest's transaction, after the campaigns, so a `VoucherUsed` knows its opening.
 *          Since Sprint 37, a voucher's currency and mint, from the token transfer of its load (voucher_tokens).
 *          Since Sprint 47, a kind 19 Cake's events are stored under the Cake (`events.subject`), with no table.
 * Version: 0.0.3 (Sprint 47: the Cake's events; 0.0.2, Sprint 37: a voucher's currency)
 * Sprint:  31 (indexer v3); 37 (lane s37a); 47 (lane qs)
 */
import type { BrotEvent, Cluster } from "@brot/sdk/read";

import { revive, STORED_EVENT, type StoredEvent } from "./codec";
import type { Store } from "./db/store";
import { potOf } from "./pot-events";
import { inserter } from "./project";
import type { Row } from "./project-entries";
import { projectPot } from "./project-pot";

/** A record's address; `from` is the place of the earliest event a write stored for it (a pot's projection starts there). */
export type Subject = {
  kind: "credits" | "voucher" | "cake" | "pot";
  key: string;
  from?: { slot: number; ord: number };
};

/**
 * The record a campaign-less event, or a `VoucherUsed`, belongs to; null for any other. Since Sprint 50 a pot's events,
 * and its Cake's `CakeRecorded` and `CakeResolved` (`potCakes`: the Cake addresses the writer found to be a pot's,
 * `["pot_cake", owner]`), belong to the pot: one record, one gap check (pot-events.ts).
 */
export function subjectOf(
  event: BrotEvent,
  potCakes: ReadonlySet<string> = new Set(),
  reserved: ReadonlySet<string> = new Set(),
): Subject | null {
  const pot = potOf(event, potCakes, reserved);
  if (pot !== null) return { kind: "pot", key: pot };
  switch (event.name) {
    case "CreditsSet":
    case "CreditsClosed":
      return { kind: "credits", key: event.data.creator };
    case "VoucherLoaded":
    case "VoucherUsed":
    case "VoucherReclaimed":
      return { kind: "voucher", key: event.data.voucher };
    // Sprint 47: a kind 19 Cake's events, read whole by its route (cakes.ts, api/cake.ts); no table of their own.
    case "CakeCreated":
    case "CakeReleased":
    case "CakeRecorded":
    case "CakeResolved":
      return { kind: "cake", key: event.data.cake };
    default:
      return null;
  }
}

/** The earlier of two places in the chain (a write's earliest event of a record). */
export const earliest = (a: { slot: number; ord: number } | undefined, b: { slot: number; ord: number }) =>
  a !== undefined && (a.slot < b.slot || (a.slot === b.slot && a.ord <= b.ord)) ? a : b;

type Stored = StoredEvent & { opening: number | null };

function eventsOf(store: Store, subject: string): Stored[] {
  return store.db
    .query(`SELECT ${STORED_EVENT}, opening FROM events WHERE subject = ? ORDER BY slot, ord, ix_index, inner_index`)
    .all(subject) as Stored[];
}

function projectCredits(store: Store, creator: string): void {
  store.db.run("DELETE FROM credits WHERE creator = ?", [creator]);
  let row: Row | null = null;
  let grants = 0;
  for (const stored of eventsOf(store, creator)) {
    const event = revive(stored);
    if (event.name === "CreditsSet") {
      grants += 1;
      const d = event.data;
      row = {
        ...{ creator, loaf: d.loaf, batch: d.batch, bakery: d.bakery, level: d.level },
        ...{ expires_at: Number(d.expiresAt), revision: d.revision, set_by: d.signer, rent_payer: d.rentPayer },
        ...{ grants, updated_slot: stored.slot, closed: 0, rent_returned: "0" },
      };
    } else if (event.name === "CreditsClosed" && row !== null) {
      Object.assign(row, { closed: 1, updated_slot: stored.slot, rent_returned: event.data.rentReturned.toString() });
    }
  }
  if (row !== null) inserter(store, "credits")(row);
}

function projectVoucher(store: Store, voucher: string): void {
  store.db.run("DELETE FROM vouchers WHERE voucher = ?", [voucher]);
  const token = store.db.prepare(
    "SELECT mint FROM voucher_tokens WHERE signature = ? AND ix_index = ? AND voucher = ?",
  );
  const rows: Row[] = [];
  for (const stored of eventsOf(store, voucher)) {
    const event = revive(stored);
    const current = rows[rows.length - 1];
    if (event.name === "VoucherLoaded") {
      const d = event.data;
      rows.push({
        ...{ voucher, generation: rows.length + 1, baker: d.baker, loaded_by: d.loadedBy },
        ...{ lamports: d.lamports.toString(), nonce: d.nonce.toString(), expires_at: Number(d.expiresAt) },
        ...{ loaded_slot: stored.slot, loaded_time: stored.block_time, state: "loaded" },
        ...{ campaign: null, opening: null, spent_slot: null, reclaimed_slot: null, rent_returned: "0" },
        ...currencyOf(token.get(stored.signature, stored.ix_index, voucher) as { mint: string } | null),
      });
    } else if (event.name === "VoucherUsed" && current?.state === "loaded") {
      Object.assign(current, {
        state: "spent",
        campaign: event.data.campaign,
        opening: stored.opening,
        spent_slot: stored.slot,
      });
    } else if (event.name === "VoucherReclaimed" && current?.state === "loaded") {
      Object.assign(current, {
        ...{ state: "reclaimed", reclaimed_slot: stored.slot },
        rent_returned: event.data.rentReturned.toString(),
      });
    }
  }
  const insert = inserter(store, "vouchers");
  for (const row of rows) insert(row);
}

/** A voucher's currency (Sprint 37): USDC, with its mint, when its load moved tokens into its vault; SOL otherwise. */
const currencyOf = (loaded: { mint: string } | null) =>
  loaded ? { currency: "Usdc", mint: loaded.mint } : { currency: "Sol", mint: null };

/** Rewrites the record's row(s); a Cake has none (its events are its record). */
export function projectSubject(store: Store, subject: Subject, cluster: Cluster = "devnet"): void {
  if (subject.kind === "credits") projectCredits(store, subject.key);
  else if (subject.kind === "voucher") projectVoucher(store, subject.key);
  else if (subject.kind === "pot") projectPot(store, subject.key, cluster, subject.from);
}
