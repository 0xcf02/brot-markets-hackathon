/**
 * Purpose: one ledger file of the ledger service (V5-PROGRAM-SPEC 1.0 §9.1; Sprint 31): a SQLite file per domain, each
 *          an evidence file the chain cannot rebuild (a registered K-05 exception, K-05-REGISTER.md), opened through
 *          bun:sqlite in WAL mode with a busy timeout. A new empty file gets its domain's schema, its marks (`PRAGMA
 *          application_id`, `PRAGMA user_version`) and its `ledger_meta` (the domain, and what the domain names, such
 *          as a payout ledger's program and memo prefix), in one transaction. Any other file is refused and left as it
 *          was: another application's id (the indexer's file, the referral ledger, another domain's), another version,
 *          tables without marks, or a `ledger_meta` that names another domain or program. Never migrated in place: once
 *          installed, a change of version is a reviewed migration. Also a throwaway in-memory copy, for a dry run, and
 *          the `VACUUM INTO` snapshot the nightly backup takes. Since Sprint 32 (its privacy review), a writable file
 *          runs with `secure_delete` on, so a deleted row's bytes (an erased name) are overwritten, not left in a free
 *          page for the server's own backups to copy; `checkpoint` moves the WAL into the file and truncates it after
 *          an erasure, and says whether it could (a reader holding an older snapshot stops it: the second review). A
 *          store says whether it was opened for writing (`writable`). A file opened with a cluster is bound to it
 *          (`ledger_meta`'s `cluster`), so a devnet run never writes into a mainnet data directory (the third review).
 * Version: 0.3.0 (the third review: the cluster binding; 0.2.0, `writable`, the checkpoint's result)
 * Sprint:  31 (the ledger service); 32
 */
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";

export type Store = { readonly db: Database; readonly writable: boolean; tx<T>(work: () => T): T; close(): void };

/** A domain's file: its name, its marks, its schema and what its `ledger_meta` must say. */
export type DomainSpec = {
  name: string;
  applicationId: number;
  version: number;
  schema: readonly string[];
  meta?: Readonly<Record<string, string>>;
};

/** A file the ledger service will not use as the domain asked for. */
export class LedgerRefused extends Error {
  override name = "LedgerRefused";
}

const one = <T>(db: Database, sql: string) => db.query(sql).get() as T;

function metaOf(db: Database): Map<string, string> {
  const rows = db.query("SELECT key, value FROM ledger_meta").all() as { key: string; value: string }[];
  return new Map(rows.map((r) => [r.key, r.value]));
}

/** Checks a file's marks against `spec` (and `bound`), or gives a new empty file its schema; throws otherwise. */
function prepare(
  db: Database,
  spec: DomainSpec,
  readonly: boolean,
  bound: Readonly<Record<string, string>> = {},
): void {
  const app = one<{ application_id: number }>(db, "PRAGMA application_id").application_id;
  const version = one<{ user_version: number }>(db, "PRAGMA user_version").user_version;
  const tables = one<{ n: number }>(db, "SELECT count(*) AS n FROM sqlite_master").n;
  const meta = { domain: spec.name, ...spec.meta, ...bound };
  if (app === 0 && version === 0 && tables === 0 && !readonly) {
    db.transaction(() => {
      db.exec("CREATE TABLE ledger_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      for (const sql of spec.schema) db.exec(sql);
      for (const [key, value] of Object.entries(meta))
        db.run("INSERT INTO ledger_meta (key, value) VALUES (?, ?)", [key, value]);
      db.exec(`PRAGMA application_id = ${spec.applicationId}`);
      db.exec(`PRAGMA user_version = ${spec.version}`);
    })();
    return;
  }
  if (app !== spec.applicationId) throw new LedgerRefused(`not a ${spec.name} ledger: refused, left as it was`);
  if (version !== spec.version) throw new LedgerRefused(`${spec.name} ledger version ${version}, not ${spec.version}`);
  const found = metaOf(db);
  for (const [key, value] of Object.entries(meta))
    if (found.get(key) !== value)
      throw new LedgerRefused(`this ledger's ${key} is ${found.get(key) ?? "(none)"}, not ${value}: refused`);
}

const storeOf = (db: Database, writable: boolean): Store => ({
  ...{ db, writable },
  ...{ tx: <T>(work: () => T): T => db.transaction(work)(), close: () => db.close() },
});

/**
 * Moves the WAL into the file and truncates it, so no older page (an erased row's) is left in either; true when all of
 * it moved, false when a reader of an older snapshot stopped it (after the busy timeout).
 */
export function checkpoint(store: Store): boolean {
  const r = store.db.query("PRAGMA wal_checkpoint(TRUNCATE)").get() as {
    busy: number;
    log: number;
    checkpointed: number;
  };
  return r.busy === 0 && r.log === r.checkpointed;
}

/**
 * Opens (or, unless read-only, creates) the domain's file at `path`; `:memory:` gives an empty one. With `cluster`, the
 * file is bound to it: a new file records it in `ledger_meta`, and a file of another cluster, or of none, is refused.
 */
export function openDomain(
  path: string,
  spec: DomainSpec,
  options: { readonly?: boolean; cluster?: string } = {},
): Store {
  const readonly = options.readonly === true;
  if (readonly && path !== ":memory:" && !existsSync(path))
    throw new LedgerRefused(`no ${spec.name} ledger at ${path}`);
  const db = readonly ? new Database(path, { readonly: true, strict: true }) : new Database(path, { strict: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    if (!readonly && path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
    if (!readonly) db.exec("PRAGMA secure_delete = ON");
    prepare(db, spec, readonly, options.cluster === undefined ? {} : { cluster: options.cluster });
  } catch (error) {
    db.close();
    throw error;
  }
  return storeOf(db, !readonly);
}

/** A throwaway in-memory copy of the file at `path` (or an empty one without it), for a dry run. */
export function domainCopy(path: string | null, spec: DomainSpec): Store {
  if (path === null || !existsSync(path)) return openDomain(":memory:", spec);
  const source = openDomain(path, spec, { readonly: true });
  const bytes = source.db.serialize();
  source.close();
  // A WAL file's header says so (bytes 18 and 19 are 2); an in-memory image must say rollback journal (1).
  bytes[18] = 1;
  bytes[19] = 1;
  const db = Database.deserialize(bytes, { strict: true });
  prepare(db, spec, false);
  return storeOf(db, true);
}

/** Copies the file at `source` whole into the new file `target`, consistent at one moment; returns nothing. */
export function snapshotDomain(source: string, target: string, spec: DomainSpec): void {
  if (existsSync(target)) throw new LedgerRefused("a snapshot writes a new file; this one exists");
  const store = openDomain(source, spec, { readonly: true });
  try {
    store.db.query("VACUUM INTO ?").run(target);
  } finally {
    store.close();
  }
}
