/**
 * Purpose: what the read API asks of the ledger on every keyed request, and the keys' retention (Sprint 38). `useKey`
 *          takes a presented key's SHA-256 and, in one transaction, finds its key, refuses it when unknown or revoked
 *          (one answer for both, so a revoked key tells nothing more), refuses it once its daily quota is used (the
 *          day a UTC calendar day), and otherwise counts the request: one row per key per UTC day, a count, no address,
 *          path, parameter or wallet. A revocation is seen by the next request: the API keeps no cache of it. `purgeKeys`
 *          drops the day counts older than `USAGE_DAYS` (90 [PROP]), the nonces whose window has passed, and the label
 *          and contact of every holder whose keys have all been revoked for `HOLDER_DAYS` (90 [PROP]); then a
 *          checkpoint, `secure_delete` being on. Pure over its store.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { checkpoint, type Store } from "../store";
import { eraseHolder } from "./book";

/** How long the day counts are kept, in days [PROP]. */
export const USAGE_DAYS = 90;
/** How long a holder's label and contact outlive the revocation of its last key, in days [PROP]. */
export const HOLDER_DAYS = 90;
const DAY = 86_400;

/** The UTC day a Unix time falls in, `YYYY-MM-DD`. */
export const dayOf = (t: number) => new Date(t * 1_000).toISOString().slice(0, 10);

export type KeyUse =
  | { ok: true; key_id: string; quota_daily: number; used: number; day: string }
  | { ok: false; reason: "unknown" }
  | { ok: false; reason: "quota"; key_id: string; quota_daily: number; used: number; day: string };

/** Looks a presented key's hash up and counts the request, or says why it may not be answered. */
export function useKey(store: Store, hash: string, now: number): KeyUse {
  return store.tx(() => {
    const key = store.db
      .query("SELECT key_id, quota_daily FROM api_keys WHERE hash = ? AND revoked_at IS NULL")
      .get(hash) as { key_id: string; quota_daily: number } | null;
    if (key === null) return { ok: false, reason: "unknown" };
    const day = dayOf(now);
    const row = store.db.query("SELECT count FROM usage WHERE key_id = ? AND day = ?").get(key.key_id, day) as {
      count: number;
    } | null;
    const used = row?.count ?? 0;
    if (used >= key.quota_daily) return { ok: false, reason: "quota", ...key, used, day };
    store.db.run(
      "INSERT INTO usage (key_id, day, count) VALUES (?, ?, 1) ON CONFLICT (key_id, day) DO UPDATE SET count = count + 1",
      [key.key_id, day],
    );
    return { ok: true, ...key, used: used + 1, day };
  });
}

export type PurgeReport = { usageRows: number; nonces: number; holdersErased: number; checkpointed: boolean };

/** Drops what is past its retention; returns what went. */
export function purgeKeys(store: Store, now: number): PurgeReport {
  const report = store.tx(() => {
    const usageRows = store.db.run("DELETE FROM usage WHERE day < ?", [dayOf(now - USAGE_DAYS * DAY)]).changes;
    const nonces = store.db.run("DELETE FROM used_requests WHERE until <= ?", [now]).changes;
    // Holders still named whose every key was revoked before the cut.
    const stale = store.db
      .query(
        `SELECT h.holder_id FROM holders h WHERE h.erased_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM api_keys k WHERE k.holder_id = h.holder_id AND (k.revoked_at IS NULL OR k.revoked_at > ?))`,
      )
      .all(now - HOLDER_DAYS * DAY) as { holder_id: string }[];
    for (const h of stale) eraseHolder(store, h.holder_id, now);
    return { usageRows, nonces, holdersErased: stale.length };
  });
  return { ...report, checkpointed: checkpoint(store) };
}

export type KeyView = {
  key_id: string;
  holder_id: string;
  /** null for a viewer, and once erased. */
  label: string | null;
  contact: string | null;
  erased: boolean;
  quota_daily: number;
  status: "active" | "revoked";
  issued_at: number;
  issued_by: string;
  revoked_at: number | null;
  revoked_by: string | null;
  replaced_by: string | null;
  used_today: number;
  used_7_days: number;
};

/** Every key, newest first, with its use today and over the last 7 UTC days; the label and contact for a signer only. */
export function listKeys(store: Store, signer: boolean, now: number): { day: string; keys: KeyView[] } {
  const today = dayOf(now);
  const rows = store.db
    .query(
      `SELECT k.key_id, k.holder_id, h.label, h.contact, h.erased_at, k.quota_daily, k.issued_at, k.issued_by,
              k.revoked_at, k.revoked_by, k.replaced_by,
              COALESCE((SELECT count FROM usage u WHERE u.key_id = k.key_id AND u.day = ?), 0) AS used_today,
              COALESCE((SELECT SUM(count) FROM usage u WHERE u.key_id = k.key_id AND u.day >= ?), 0) AS used_7_days
         FROM api_keys k JOIN holders h ON h.holder_id = k.holder_id
        ORDER BY k.issued_at DESC, k.key_id`,
    )
    .all(today, dayOf(now - 6 * DAY)) as (Omit<KeyView, "erased" | "status"> & { erased_at: number | null })[];
  const keys = rows.map(({ erased_at, ...k }) => ({
    ...k,
    label: signer ? k.label : null,
    contact: signer ? k.contact : null,
    erased: erased_at !== null,
    status: k.revoked_at === null ? ("active" as const) : ("revoked" as const),
  }));
  return { day: today, keys };
}
