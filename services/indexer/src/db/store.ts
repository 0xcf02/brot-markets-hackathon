/**
 * Purpose: the indexer's SQLite file behind a small adapter (TP §3.5, §4; Sprint 08): bun:sqlite in WAL mode with
 *          `synchronous = NORMAL` and a busy timeout; the schema created on a new file, with the program id it is built
 *          from in `meta`; a file of another schema version, of another program (the v5 program has a new id, so its
 *          indexer starts a fresh file), or one that is not the indexer's (tables and no version, or another
 *          application's id, as the ledgers carry), refused, never migrated in place (rebuild it instead). One
 *          writer, the ingest; readers open it read-only. `tx` runs one SQLite transaction (a nested call is a
 *          savepoint); `dump` lists the rebuildable rows in a fixed order, for the rebuild check.
 * Version: 0.2.0 (Sprint 31: schema 3 and the program id in `meta`; 0.1.1, a file with another application's id refused)
 * Sprint:  08 (indexer, API, relay and points); 14 (lane L14R); 31 (indexer v3)
 */
import { Database } from "bun:sqlite";
import { PROGRAM_ID } from "@brot/sdk/read";

import { REBUILDABLE, SCHEMA, SCHEMA_VERSION } from "./schema";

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
    }
  } catch (error) {
    db.close();
    throw error;
  }
  return { db, tx: (work) => db.transaction(work)(), close: () => db.close() };
}

/** Every rebuildable row, table by table, in a fixed order: two files with equal dumps hold the same content. */
export function dump(store: Store): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const { table, columns, order } of REBUILDABLE)
    out[table] = store.db.query(`SELECT ${columns} FROM ${table} ORDER BY ${order}`).all();
  return out;
}
