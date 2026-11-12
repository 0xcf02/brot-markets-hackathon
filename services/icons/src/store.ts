/**
 * Purpose: the icon cache on disk (Sprint 43 §7.2, item 4): the pictures as files under `ICONS_DIR/files`, named by
 *          their SHA-256 (0600), and a SQLite index (`ICONS_DIR/index.sqlite`) of mint → hash, type, fetched_at and
 *          outcome (`ok`, or a failure reason's name). A success is fresh for 7 days and a failure for 1, then fetched
 *          again, so a creator who swaps the picture is caught within a week. A file no row points to any more is
 *          deleted when its last row changes (a failure, a new picture, a hidden mint's `forget`). Nothing about a
 *          visitor is kept. The directory is created 0700 and must not be inside the repository (config.ts).
 *          Since the security review (M2, L2, L3): a picture is written to a temporary name and renamed, so a crash
 *          never leaves a cut file under its hash; a mint with no metadata is fresh for five minutes only; and `sweep`
 *          drops rows nobody asked for again (a picture after twice its freshness, a failure after its own) and then
 *          evicts the oldest pictures until the files fit `maxBytes`.
 * Version: 0.2.0 (the security review: atomic writes, the sweep and the quota; 0.1.0, the cache)
 * Sprint:  43 (the token beside its ticker)
 */
import { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FRESH_OK_S = 7 * 86_400;
export const FRESH_FAIL_S = 86_400;
/** A mint with no metadata yet (a launch may add it a moment later): asked again after five minutes. */
export const FRESH_NO_METADATA_S = 300;
const TEMP = ".tmp-";

export type Entry = { mint: string; hash: string | null; type: string | null; fetchedAt: number; outcome: string };
export type Stored = { bytes: Uint8Array; type: string; hash: string };

export type Store = {
  get(mint: string): Entry | null;
  fresh(entry: Entry, now: number): boolean;
  read(entry: Entry): Stored | null;
  putOk(mint: string, bytes: Uint8Array, type: string, now: number): Stored;
  putFail(mint: string, reason: string, now: number): void;
  forget(mint: string): void;
  /** Drops what nobody asked for again, then the oldest pictures past `maxBytes`; how many rows went. */
  sweep(now: number, maxBytes: number): number;
  /** The pictures' bytes on disk, each file counted once. */
  bytes(): number;
  close(): void;
};

const freshFor = (outcome: string): number =>
  outcome === "ok" ? FRESH_OK_S : outcome === "no_metadata" ? FRESH_NO_METADATA_S : FRESH_FAIL_S;

export function createStore(dir: string): Store {
  const files = join(dir, "files");
  mkdirSync(files, { recursive: true, mode: 0o700 });
  const db = new Database(join(dir, "index.sqlite"), { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run(
    "CREATE TABLE IF NOT EXISTS icons (mint TEXT PRIMARY KEY, hash TEXT, type TEXT, fetched_at INTEGER NOT NULL, outcome TEXT NOT NULL, size INTEGER NOT NULL DEFAULT 0)",
  );
  // A write a crash cut short never got its name; its temporary file goes at the start.
  for (const name of readdirSync(files)) if (name.startsWith(TEMP)) rmSync(join(files, name), { force: true });
  const select = db.query<
    { mint: string; hash: string | null; type: string | null; fetched_at: number; outcome: string },
    [string]
  >("SELECT mint, hash, type, fetched_at, outcome FROM icons WHERE mint = ?");
  const upsert = db.query(
    "INSERT INTO icons (mint, hash, type, fetched_at, outcome, size) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(mint) DO UPDATE SET hash = excluded.hash, type = excluded.type, fetched_at = excluded.fetched_at, outcome = excluded.outcome, size = excluded.size",
  );
  const remove = db.query("DELETE FROM icons WHERE mint = ?");
  const users = db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM icons WHERE hash = ?");
  const total = db.query<{ n: number }, []>(
    "SELECT COALESCE(SUM(size), 0) AS n FROM (SELECT DISTINCT hash, size FROM icons WHERE hash IS NOT NULL)",
  );
  const stale = db.query<{ mint: string }, [number, number, number, number]>(
    "SELECT mint FROM icons WHERE (outcome = 'ok' AND fetched_at <= ?) OR (outcome = 'no_metadata' AND fetched_at <= ?) OR (outcome NOT IN ('ok', 'no_metadata') AND fetched_at <= ?) LIMIT ?",
  );
  const oldest = db.query<{ mint: string }, [number]>(
    "SELECT mint FROM icons WHERE outcome = 'ok' ORDER BY fetched_at LIMIT ?",
  );
  const fileOf = (hash: string) => join(files, hash);

  const get = (mint: string): Entry | null => {
    const row = select.get(mint);
    return row
      ? { mint: row.mint, hash: row.hash, type: row.type, fetchedAt: row.fetched_at, outcome: row.outcome }
      : null;
  };
  /** Deletes `hash`'s file when no row points to it any more. */
  const release = (hash: string | null) => {
    if (hash !== null && users.get(hash)!.n === 0) rmSync(fileOf(hash), { force: true });
  };

  const forget = (mint: string) => {
    const before = get(mint)?.hash ?? null;
    remove.run(mint);
    release(before);
  };
  const bytes = () => total.get()!.n;

  return {
    get,
    fresh: (entry, now) => now - entry.fetchedAt < freshFor(entry.outcome),
    read(entry) {
      if (entry.outcome !== "ok" || entry.hash === null || entry.type === null) return null;
      try {
        return { bytes: new Uint8Array(readFileSync(fileOf(entry.hash))), type: entry.type, hash: entry.hash };
      } catch {
        return null;
      }
    },
    putOk(mint, bytes, type, now) {
      const hash = createHash("sha256").update(bytes).digest("hex");
      if (!existsSync(fileOf(hash))) {
        const temp = join(files, `${TEMP}${randomBytes(8).toString("hex")}`);
        writeFileSync(temp, bytes, { mode: 0o600 });
        renameSync(temp, fileOf(hash));
      }
      const before = get(mint)?.hash ?? null;
      upsert.run(mint, hash, type, now, "ok", bytes.byteLength);
      if (before !== hash) release(before);
      return { bytes, type, hash };
    },
    putFail(mint, reason, now) {
      const before = get(mint)?.hash ?? null;
      upsert.run(mint, null, null, now, reason, 0);
      release(before);
    },
    forget,
    bytes,
    sweep(now, maxBytes) {
      let gone = 0;
      for (;;) {
        const rows = stale.all(now - 2 * FRESH_OK_S, now - FRESH_NO_METADATA_S, now - FRESH_FAIL_S, 500);
        rows.forEach((row) => forget(row.mint));
        gone += rows.length;
        if (rows.length < 500) break;
      }
      // The oldest pictures first, one at a time, stopping as soon as the files fit.
      while (bytes() > maxBytes) {
        const rows = oldest.all(50);
        if (rows.length === 0) break;
        for (const row of rows) {
          forget(row.mint);
          gone += 1;
          if (bytes() <= maxBytes) break;
        }
      }
      return gone;
    },
    close: () => db.close(),
  };
}
