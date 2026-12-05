/**
 * Purpose: the indexer's pot tables (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 4.3 and 9; Sprint 50, lane qs), all
 *          rebuildable from the stored events and additive: a new file creates them with the schema, a schema-5 file gains
 *          them at its first writable open (`CREATE TABLE IF NOT EXISTS`), so the release needs no rebuild from the
 *          program's first signature, which the free RPC plan cannot afford; a reader of an older file finds none and
 *          serves no pot. `pots`: one row per opening of a pot's address (a closed pot's address is opened again by the
 *          same question), the summary columns a list needs and, as JSON, the names and the rest of the pot route's
 *          answer (project-pot.ts). `pot_entries`: one row per wallet and answer of an opening, what it put in and what
 *          its settlement paid. The Crumbs rows of a pot go to the existing `crumbs_inputs`, under the pot's address.
 *          Since Sprint 51, `pots.review_ends_at` (`upgradePots` adds it to an older table).
 * Version: 0.2.0 (Sprint 51: `review_ends_at`; 0.1.0)
 * Sprint:  50 (lane qs: the pot); 51
 */
import type { Database } from "bun:sqlite";

export const SCHEMA_POTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS pots (
    pot TEXT NOT NULL, opening INTEGER NOT NULL, cake TEXT NOT NULL, complete INTEGER NOT NULL,
    opened_slot INTEGER NOT NULL, house_demo INTEGER, origin TEXT NOT NULL, tier TEXT NOT NULL, currency TEXT NOT NULL, creator TEXT NOT NULL,
    answer_count INTEGER NOT NULL, opens_at INTEGER NOT NULL, entries_close_at INTEGER NOT NULL,
    deadline_at INTEGER NOT NULL, phase TEXT NOT NULL, cancelled INTEGER NOT NULL, void_reason TEXT, settle_mode TEXT,
    winners TEXT, wallets INTEGER NOT NULL, prize_lamports TEXT NOT NULL, resolved_at INTEGER, closed_at INTEGER,
    closed_slot INTEGER, last_slot INTEGER NOT NULL, names TEXT, pools TEXT NOT NULL, detail TEXT NOT NULL,
    review_ends_at INTEGER, pending_fee TEXT, book_closes_at INTEGER,
    PRIMARY KEY (pot, opening))`,
  `CREATE INDEX IF NOT EXISTS pots_phase ON pots (phase, closed_slot)`,
  `CREATE TABLE IF NOT EXISTS pot_entries (
    pot TEXT NOT NULL, opening INTEGER NOT NULL, baker TEXT NOT NULL, answer INTEGER NOT NULL,
    amount TEXT NOT NULL, turbo TEXT NOT NULL, voucher TEXT NOT NULL, joins INTEGER NOT NULL,
    first_slot INTEGER NOT NULL, first_signature TEXT NOT NULL, first_ix INTEGER NOT NULL, first_inner INTEGER NOT NULL,
    last_slot INTEGER NOT NULL, settled INTEGER NOT NULL, paid TEXT, turbo_paid TEXT, net TEXT, settlement TEXT,
    PRIMARY KEY (pot, opening, baker, answer))`,
  `CREATE INDEX IF NOT EXISTS pot_entries_baker ON pot_entries (baker)`,
  `CREATE INDEX IF NOT EXISTS pot_entries_settlement ON pot_entries (settlement)`,
];

/**
 * Sprint 51: `pots.review_ends_at` (the end of the review window the pot copied: `resolved_at` plus `review_window_secs`,
 * null before the result) and `pots.pending_fee` (what Brot's fee waits to move once the snapshot is taken: pot-pending.ts) are
 * columns an older pots table lacks, added as the last ones, in this order, so an upgraded file and a new one have the same
 * columns in the same order. A pot projected before the upgrade gains them at its next event.
 */
export function upgradePots(db: Database): void {
  const columns = db.query("PRAGMA table_info(pots)").all() as { name: string }[];
  if (columns.length === 0) return;
  for (const [name, type] of [
    ["review_ends_at", "INTEGER"],
    ["pending_fee", "TEXT"],
    ["book_closes_at", "INTEGER"], // a race's touch book close, for the lists (fix round; lane qw's optional field)
  ] as const)
    if (!columns.some((c) => c.name === name)) db.exec(`ALTER TABLE pots ADD COLUMN ${name} ${type}`);
}

/** Whether `pots` has `column` (a read-only file an older writer made may lack the newest). */
export const hasPotColumn = (db: Database, column: string): boolean =>
  (db.query("PRAGMA table_info(pots)").all() as { name: string }[]).some((c) => c.name === column);

export const REBUILDABLE_POTS = [
  { table: "pots", columns: "*", order: "pot, opening" },
  { table: "pot_entries", columns: "*", order: "pot, opening, baker, answer" },
] as const;
