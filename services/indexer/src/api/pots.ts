/**
 * Purpose: a pot as a read route and in lists (`/api/v1/pots/:address` and `/api/v1/pots`; QUESTION-FORMATS-SPEC 1.0.5
 *          sections 7.2 to 7.9 and 9; Sprint 50, lane qs [PROP: names and shapes in ./pot-shapes.ts and
 *          ./pot-shapes-detail.ts]), read only from the `pots` table the ingest projects from the stored events
 *          (../project-pot.ts), no RPC: the question's names when the kept opening rebuilds the event's hash, the flags
 *          (`house_demo`, `null` when the indexer cannot tell), the schedule, every answer's books in the question's own
 *          order (never sorted by money: R-2), each subject's records (`final` only after `CakeResolved`), the Cake's
 *          result (the winners; `observed` is never served as a measured value), the snapshot once finalized and what
 *          was settled. The open list (`closed=false`) is ordered by deadline, the closed list (`closed=true`, "answered
 *          recently") by close, newest first; both paged by `limit` (1 to 100) and `offset`. A file without the tables
 *          (an older one) answers an empty list and a 404 for one pot, never a 500. Since Sprint 51 each item carries
 *          `review_ends_at`, the end of the review window the pot copied (`null` before its result), additive.
 * Version: 0.3.0 (Sprint 51: `review_ends_at`; 0.2.0, the fix round: the lists read the summary columns only, one bad
 *          row is a null item; 0.1.0)
 * Sprint:  50 (lane qs: the pot); 51
 */
import type { Database } from "bun:sqlite";

import type { Store } from "../db/store";
import type { PotAnswer } from "./pot-shapes-detail";
import type { PotNames, PotPhase, PotSummary } from "./pot-shapes";
import { freshness } from "./queries";
import { addressOf, Refusal, whole } from "./refusal";

export const POTS_PARAMS = ["closed", "limit", "offset"] as const;
export const POTS_DEFAULT = 100;
export const POTS_MAX = 100;

export type PotRow = {
  pot: string;
  opening: number;
  cake: string;
  complete: number;
  opened_slot: number;
  house_demo: number | null;
  origin: string;
  tier: string;
  currency: string;
  creator: string;
  answer_count: number;
  opens_at: number;
  entries_close_at: number;
  deadline_at: number;
  phase: string;
  cancelled: number;
  void_reason: string | null;
  settle_mode: string | null;
  winners: string | null;
  wallets: number;
  prize_lamports: string;
  resolved_at: number | null;
  /** Sprint 51: `resolved_at` plus the review window the pot copied; absent in a row read before the upgrade. */
  review_ends_at?: number | null;
  /** Sprint 51's fix round: a race's book close (the touch book), null for any other pot; absent in a row read before the upgrade. */
  book_closes_at?: number | null;
  closed_at: number | null;
  closed_slot: number | null;
  names: string | null;
  pools: string;
  /** The route's detail JSON: read only by the pot's own route, never by a list or a wallet row. */
  detail?: string;
};

/** Every column of a summary, never the `detail` JSON, which a list and a wallet row do not serve. */
export const SUMMARY_COLUMNS =
  "pot, opening, cake, complete, opened_slot, house_demo, origin, tier, currency, creator, answer_count, opens_at, " +
  "entries_close_at, deadline_at, phase, cancelled, void_reason, settle_mode, winners, wallets, prize_lamports, " +
  "resolved_at, review_ends_at, book_closes_at, closed_at, closed_slot, names, pools";

/**
 * The summary columns for `db`: a pots table an older writer made and no writable open has upgraded yet (a read-only
 * file) lacks `review_ends_at`, which then reads `NULL`, never a failed page.
 */
export function summaryColumns(db: Database): string {
  const names = (db.query("PRAGMA table_info(pots)").all() as { name: string }[]).map((c) => c.name);
  return ["review_ends_at", "book_closes_at"].reduce(
    (sql, column) => (names.includes(column) ? sql : sql.replace(column, `NULL AS ${column}`)),
    SUMMARY_COLUMNS,
  );
}

/** `fn()`, or `null` when a stored row does not read (one bad row is one null item, never a failed page). */
export function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

const text = (n: number | null) => (n === null ? null : String(n));

/** Whether the file holds the pots' tables (an older file does not). */
export const hasPots = (db: Database) =>
  db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pots'").get() !== null;

/** A row as the list item the routes share. */
export function summaryOf(r: PotRow): PotSummary {
  return {
    ...{ pot: r.pot, opening: r.opening, cake: r.cake, complete: r.complete === 1 },
    house_demo: r.house_demo === null ? null : r.house_demo === 1,
    ...{ origin: r.origin, tier: r.tier, currency: r.currency, creator: r.creator },
    ...{ opens_at: String(r.opens_at), entries_close_at: String(r.entries_close_at) },
    ...{ deadline_at: String(r.deadline_at), phase: r.phase as PotPhase, cancelled: r.cancelled === 1 },
    ...{ void_reason: r.void_reason, settle_mode: r.settle_mode },
    winners: r.winners === null ? null : (JSON.parse(r.winners) as number[]),
    ...{ wallets: r.wallets, prize_lamports: r.prize_lamports, resolved_at: text(r.resolved_at) },
    review_ends_at: text(r.review_ends_at ?? null),
    book_closes_at: text(r.book_closes_at ?? null),
    ...{ closed_at: text(r.closed_at), closed_slot: text(r.closed_slot) },
    names: r.names === null ? null : (JSON.parse(r.names) as PotNames),
    pools: JSON.parse(r.pools) as string[],
  };
}

/** The opening asked for, or the latest; a 404 when the address never held a pot or not that opening. */
export function potRowOf(store: Store, pot: string, asked: number | undefined): PotRow {
  if (!hasPots(store.db)) throw new Refusal(404, "not_found", "No pot was opened at this address");
  const latest = (store.db.query("SELECT max(opening) AS o FROM pots WHERE pot = ?").get(pot) as { o: number | null })
    .o;
  if (latest === null) throw new Refusal(404, "not_found", "No pot was opened at this address");
  if (asked !== undefined && asked > latest) throw new Refusal(404, "not_found", "No such opening at this address");
  return store.db.query("SELECT * FROM pots WHERE pot = ? AND opening = ?").get(pot, asked ?? latest) as PotRow;
}

/** `GET /api/v1/pots/:address?opening=`. */
export function potAnswer(store: Store, address: string, q: Map<string, string>): PotAnswer {
  const row = potRowOf(store, addressOf(address), whole(q.get("opening"), "opening", 1, 1_000_000));
  return { ...freshness(store), ...summaryOf(row), ...(JSON.parse(row.detail ?? "{}") as object) } as PotAnswer;
}

/** `GET /api/v1/pots?closed=&limit=&offset=`. */
export function potsAnswer(store: Store, q: Map<string, string>) {
  const flag = q.get("closed");
  if (flag !== undefined && flag !== "true" && flag !== "false")
    throw new Refusal(400, "bad_parameter", "closed must be true or false");
  const limit = whole(q.get("limit"), "limit", 1, POTS_MAX) ?? POTS_DEFAULT;
  const offset = whole(q.get("offset"), "offset", 0, 100_000_000) ?? 0;
  if (!hasPots(store.db)) return { ...freshness(store), total: 0, offset, limit, items: [] };
  const where = flag === undefined ? "1 = 1" : flag === "true" ? "phase = 'closed'" : "phase != 'closed'";
  const order =
    flag === "true"
      ? "closed_slot DESC, pot, opening"
      : flag === "false"
        ? "deadline_at, pot, opening"
        : "pot, opening";
  const { n } = store.db.query(`SELECT count(*) AS n FROM pots WHERE ${where}`).get() as { n: number };
  const rows = store.db
    .query(`SELECT ${summaryColumns(store.db)} FROM pots WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(limit, offset) as PotRow[];
  return { ...freshness(store), total: n, offset, limit, items: rows.map((r) => safe(() => summaryOf(r))) };
}
