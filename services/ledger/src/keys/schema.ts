/**
 * Purpose: the ledger's API-key domain (Sprint 38, the open API with keys; V5-PROGRAM-SPEC 1.0 §9.5): one SQLite file,
 *          `keys.sqlite`, with its own application id ("BRKY"), so no other domain's file opens as it. It holds each
 *          key's SHA-256 only, never the key (the panel's browser makes the key and sends its hash, keys/request.ts),
 *          with its public id, its holder, its daily quota, who issued and revoked it (an operator id, never a name)
 *          and what replaced it on a rotation; each holder's label and optional contact, beside the keys so a
 *          revocation can erase them; the requests per key per UTC day (no address, path, parameter or wallet); and
 *          each verified request's nonce until its window has passed, so a restart never lets a signed text apply
 *          twice. Not in the nightly backup (domains.ts's DOMAIN_FILES is not this lane's): losing the file refuses
 *          every key until the team issues new ones [PROP]; the host's own 30-day server backups do copy it, so an
 *          erased label or contact leaves this file at once and those copies up to 30 days later. Opened only when
 *          LEDGER_KEYS_ENABLED is `on` and LEDGER_KEYS_SECRET_FILE is set (keys/mount.ts).
 * Version: 0.1.1 (the fix round: the host's backups named)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import type { DomainSpec } from "../store";

/** Four ASCII letters as a 32-bit `application_id`, as domains.ts spells the others. */
const tag = (letters: string) => [...letters].reduce((id, c) => id * 256 + c.charCodeAt(0), 0);

export const KEYS_FILE = "keys.sqlite";

/** A key's public id: 12 lowercase hex characters (6 random bytes, made in the panel's browser). */
export const KEY_ID = /^[0-9a-f]{12}$/;
/** A key's SHA-256, 64 lowercase hex characters. */
export const KEY_HASH = /^[0-9a-f]{64}$/;
/** The daily quota a key may be given, inclusive [PROP]. */
export const QUOTA_MIN = 1;
export const QUOTA_MAX = 100_000;

export const KEYS: DomainSpec = {
  name: "keys",
  applicationId: tag("BRKY"),
  version: 1,
  schema: [
    `CREATE TABLE holders (
      holder_id TEXT PRIMARY KEY, label TEXT, contact TEXT, created_at INTEGER NOT NULL, erased_at INTEGER,
      CHECK ((erased_at IS NULL AND label IS NOT NULL) OR (erased_at IS NOT NULL AND label IS NULL AND contact IS NULL)))`,
    `CREATE TABLE api_keys (
      key_id TEXT PRIMARY KEY CHECK (length(key_id) = 12),
      hash TEXT NOT NULL UNIQUE CHECK (length(hash) = 64),
      holder_id TEXT NOT NULL REFERENCES holders (holder_id),
      quota_daily INTEGER NOT NULL CHECK (quota_daily BETWEEN ${QUOTA_MIN} AND ${QUOTA_MAX}),
      issued_at INTEGER NOT NULL, issued_by TEXT NOT NULL,
      revoked_at INTEGER, revoked_by TEXT, replaced_by TEXT,
      CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)))`,
    `CREATE TABLE usage (
      key_id TEXT NOT NULL, day TEXT NOT NULL CHECK (length(day) = 10), count INTEGER NOT NULL CHECK (count >= 0),
      PRIMARY KEY (key_id, day)) WITHOUT ROWID`,
    `CREATE TABLE used_requests (nonce TEXT PRIMARY KEY, until INTEGER NOT NULL)`,
  ],
};
