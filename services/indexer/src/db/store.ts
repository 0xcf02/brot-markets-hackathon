/**
 * Purpose: the indexer's SQLite file behind a small adapter (TP §3.5, §4; Sprint 08): bun:sqlite in WAL mode with
 *          `synchronous = NORMAL` and a busy timeout; the schema created on a new file, with the program id it is built
 *          from in `meta`; a file of another schema version, of another program (the v5 program has a new id, so its
 *          indexer starts a fresh file), or one that is not the indexer's (tables and no version, or another
 *          application's id, as the ledgers carry), refused, never migrated in place (rebuild it instead). One writer,
 *          the ingest; readers open it read-only. `tx` runs one SQLite transaction (a nested call is a savepoint);
 *          `dump` lists the rebuildable rows in a fixed order, for the rebuild check. Since Sprint 32, the cluster too:
 *          `stampGenesis` records the cluster stamp of the RPC the file is built from (its genesis hash, `fork:` before
 *          it for a Surfpool fork: cluster.ts), at the indexer's start and at a rebuild, on an empty file only, and
 *          refuses a file built from another cluster (the program has one id on every cluster, so only this tells a
 *          devnet file from a mainnet one; the ledger's statements carry it to the payout pipeline). Since Sprint 46's
 *          fix round, a writable open adds the skipped events' table to a schema-5 file (db/skipped.ts, additive);
 *          since Sprint 48, the Cakes' creating instructions' table too (../cake-content.ts, additive); since Sprint
 *          50, the pots' opening and their projections' tables (../pot-content.ts, ../pot-schema.ts, additive).
 * Version: 0.3.2 (Sprint 48: the Cakes' contents; 0.3.1, Sprint 46: the skipped events' table; 0.3.0, Sprint 32: the
 *          cluster stamp; 0.2.0, schema 3)
 * Sprint:  08 (indexer, API, relay and points); 14 (lane L14R); 31 (indexer v3); 32 (the genesis hash); 46; 48
 */
import { Database } from "bun:sqlite";
import { PROGRAM_ID } from "@brot/sdk/read";

import { SCHEMA_CAKE_CONTENTS } from "../cake-content";
import { SCHEMA_POT_CONTENTS } from "../pot-content";
import { SCHEMA_POTS, upgradePots } from "../pot-schema";
import { REBUILDABLE, SCHEMA, SCHEMA_VERSION } from "./schema";
import { SCHEMA_SKIPPED } from "./skipped";

export type Store = {
  readonly db: Database;
  tx<T>(work: () => T): T;
  close(): void;
};

/** A file the indexer will not open as it is. */
export class StoreRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreRefused";
  }
}

const one = <T>(db: Database, sql: string) => db.query(sql).get() as T;

export function openStore(path: string, options: { readonly?: boolean; programId?: string } = {}): Store {
  const readonly = options.readonly === true;
  const programId = options.programId ?? PROGRAM_ID;
  const db = readonly ? new Database(path, { readonly: true, strict: true }) : new Database(path, { strict: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    if (!readonly) {
      db.exec("PRAGMA journal_mode = WAL");
      db.exec("PRAGMA synchronous = NORMAL");
    }
    const version = one<{ user_version: number }>(db, "PRAGMA user_version").user_version;
    if (one<{ application_id: number }>(db, "PRAGMA application_id").application_id !== 0)
      throw new StoreRefused("not the indexer's file: it carries another application's id (a ledger?)");
    if (version === 0) {
      if (one<{ n: number }>(db, "SELECT count(*) AS n FROM sqlite_master").n > 0)
        throw new StoreRefused("not the indexer's file: it has tables and no schema version");
      if (readonly) throw new StoreRefused("an empty file: the ingest creates the schema");
      db.transaction(() => {
        for (const sql of SCHEMA) db.exec(sql);
        db.run("INSERT INTO meta (key, value) VALUES ('program_id', ?)", [programId]);
        db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      })();
    } else if (version !== SCHEMA_VERSION) {
      throw new StoreRefused(`schema version ${version}, not ${SCHEMA_VERSION}: rebuild the file`);
    } else {
      const row = db.query("SELECT value FROM meta WHERE key = 'program_id'").get() as { value: string } | null;
      if (row?.value !== programId)
        throw new StoreRefused(`built from the program ${row?.value ?? "(none)"}, not ${programId}: start a new file`);
      // Sprint 46's fix round: the skipped events' table is additive, so a schema-5 file gains it here (skipped.ts);
      // since Sprint 48, the Cakes' creating instructions too (../cake-content.ts).
      if (!readonly) {
        for (const sql of [...SCHEMA_SKIPPED, ...SCHEMA_CAKE_CONTENTS, ...SCHEMA_POT_CONTENTS, ...SCHEMA_POTS])
          db.exec(sql);
        upgradePots(db); // Sprint 51: `pots.review_ends_at`, one column an older pots table lacks
      }
    }
  } catch (error) {
    db.close();
    throw error;
  }
  return { db, tx: (work) => db.transaction(work)(), close: () => db.close() };
}

/**
 * Records `stamp` (cluster.ts) as the cluster the file is built from, on an empty file only; refuses a file another
 * cluster's RPC built, and one that already holds rows with no stamp (which RPC built them cannot be told).
 */
export function stampGenesis(store: Store, stamp: string): void {
  const row = store.db.query("SELECT value FROM meta WHERE key = 'genesis_hash'").get() as { value: string } | null;
  if (row !== null) {
    if (row.value !== stamp)
      throw new StoreRefused(`built from the cluster ${row.value}, not ${stamp}: start a new file`);
    return;
  }
  if ((store.db.query("SELECT count(*) AS n FROM signatures").get() as { n: number }).n > 0)
    throw new StoreRefused("a file that holds rows but names no cluster: rebuild it from its cluster's RPC");
  store.db.run("INSERT INTO meta (key, value) VALUES ('genesis_hash', ?)", [stamp]);
}

/** The file's cluster stamp (its RPC's genesis hash, `fork:` before it for a fork); null before its first start. */
export const genesisOf = (store: Store): string | null =>
  (store.db.query("SELECT value FROM meta WHERE key = 'genesis_hash'").get() as { value: string } | null)?.value ??
  null;

/** Every rebuildable row, table by table, in a fixed order: two files with equal dumps hold the same content. */
export function dump(store: Store): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const { table, columns, order } of REBUILDABLE)
    out[table] = store.db.query(`SELECT ${columns} FROM ${table} ORDER BY ${order}`).all();
  return out;
}
