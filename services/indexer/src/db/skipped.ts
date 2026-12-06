/**
 * Purpose: the events the indexer skipped (Sprint 46, lane qs, the fix round; red team M4 and H2, diff audit L-1), one
 *          row each, rebuildable from the chain: where it sits (signature, instruction, inner instruction, slot, the
 *          listing's place), its discriminator and size, why (`not-decoded`, `not-on-cluster`, `undecodable`), and the
 *          campaign and `seq` it names at the conventional place, or, for an undecodable event, the campaigns its
 *          transaction touches. A hole of a campaign's `seq` that a skipped event fills is explained, never re-listed;
 *          an undecodable event freezes its campaigns until a release decodes it. At a start, the signatures whose
 *          skipped events the build now knows go back to pending and are read again: no rebuild needed.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * [PROP] The table is additive: a new file creates it with the schema, and a schema-5 file gains it at its first
 * writable open (`CREATE TABLE IF NOT EXISTS`), so the release needs no rebuild from the program's first signature,
 * which the RPC's free plan cannot afford. A reader of an older file (the ledger, an export) finds no table: nothing
 * skipped.
 */
import type { Database } from "bun:sqlite";
import { EVENTS, type Cluster } from "@brot/sdk/read";
import { serviceReadsEvent } from "@brot/sdk/service-read";

import type { UnknownEvent } from "../../../keeper/src/unknown-events";

export const SCHEMA_SKIPPED: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS skipped_events (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, inner_index INTEGER NOT NULL, slot INTEGER NOT NULL,
    ord INTEGER NOT NULL, discriminator INTEGER, length INTEGER,
    why TEXT NOT NULL CHECK (why IN ('not-decoded', 'not-on-cluster', 'undecodable')),
    campaign TEXT NOT NULL DEFAULT '', seq INTEGER, PRIMARY KEY (signature, ix_index, inner_index, campaign))`,
  `CREATE INDEX IF NOT EXISTS skipped_events_campaign ON skipped_events (campaign)`,
];

export const REBUILDABLE_SKIPPED = [
  { table: "skipped_events", columns: "*", order: "signature, ix_index, inner_index, campaign" },
] as const;

const hasTable = (db: Database) =>
  db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'skipped_events'").get() !== null;

type At = { signature: string; slot: number; ord: number };

/** Records `events` of the signature at `at`; an undecodable one once per campaign its transaction touches. */
export function recordSkipped(db: Database, at: At, events: readonly UnknownEvent[], frozen: readonly string[] = []) {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO skipped_events (signature, ix_index, inner_index, slot, ord, discriminator, length, why,
       campaign, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const e of events) {
    const base = [at.signature, e.ixIndex, e.innerIndex, at.slot, at.ord, e.discriminator, e.length, e.why] as const;
    if (e.why !== "undecodable") insert.run(...base, e.campaign ?? "", e.seq === null ? null : Number(e.seq));
    else for (const campaign of frozen.length > 0 ? frozen : [""]) insert.run(...base, campaign, null);
  }
}

/** The `seq`s skipped events name for `campaign`, with their place, which may fill its holes. */
export function skippedSeqs(db: Database, campaign: string): { seq: number; slot: number; ord: number }[] {
  if (!hasTable(db)) return [];
  return db
    .query("SELECT seq, slot, ord FROM skipped_events WHERE campaign = ? AND why != 'undecodable' AND seq IS NOT NULL")
    .all(campaign) as { seq: number; slot: number; ord: number }[];
}

/** A campaign an undecodable event froze: its rows stop at its last good event, and it reads as a gap. */
export const isFrozen = (db: Database, campaign: string): boolean =>
  hasTable(db) &&
  db.query("SELECT 1 FROM skipped_events WHERE campaign = ? AND why = 'undecodable' LIMIT 1").get(campaign) !== null;

/** Every campaign an undecodable event froze. */
export const frozenCampaigns = (db: Database): string[] =>
  hasTable(db)
    ? (
        db.query("SELECT DISTINCT campaign FROM skipped_events WHERE why = 'undecodable' AND campaign != ''").all() as {
          campaign: string;
        }[]
      ).map((r) => r.campaign)
    : [];

/** Forgets a signature's skipped events: it is read again, and records anew what it still skips. */
export const forgetSignature = (db: Database, signature: string) =>
  db.run("DELETE FROM skipped_events WHERE signature = ?", [signature]);

/** Whether a service of `cluster` now reads an event of this discriminator and size (the read list, Sprint 57's A4). */
function readsNow(cluster: Cluster, discriminator: number | null, length: number | null): boolean {
  if (discriminator === null || length === null || !serviceReadsEvent(cluster, discriminator)) return false;
  const entry = EVENTS.find((e) => e.discriminator === discriminator);
  return entry !== undefined && (length === entry.decoder.fixedSize + 2 || entry.name === "ConfigChanged");
}

/**
 * At a start: every signature whose skipped events the build now reads goes back to pending, its rows forgotten, so
 * the ingest reads it again and stores what it skipped. Returns how many. An undecodable event's signature never left
 * pending: its rows stay, keeping its campaigns frozen, until a read decodes it.
 */
export function releaseKnown(db: Database, cluster: Cluster): number {
  if (!hasTable(db)) return 0;
  const rows = db
    .query("SELECT DISTINCT signature, discriminator, length FROM skipped_events WHERE why != 'undecodable'")
    .all() as { signature: string; discriminator: number | null; length: number | null }[];
  const again = new Set(rows.filter((r) => readsNow(cluster, r.discriminator, r.length)).map((r) => r.signature));
  for (const signature of again) {
    forgetSignature(db, signature);
    db.run("UPDATE signatures SET state = 'pending' WHERE signature = ?", [signature]);
  }
  return again.size;
}
