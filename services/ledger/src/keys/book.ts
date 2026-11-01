/**
 * Purpose: the API keys' writes in the ledger (Sprint 38), each from a request a record signer's wallet signed
 *          (keys/request.ts), each in one transaction with its nonce kept in the file (a restart never applies a
 *          signed text twice), the signer kept as an operator id (`key:` and the address's first 12 characters, as the
 *          panel's writes keep it, never a name): issuing a key (its id and SHA-256, a new holder with its label and
 *          optional contact, its daily quota), rotating it (a new id and hash for the same holder and quota, the old
 *          key revoked at that moment and pointing at its successor: no grace period [PROP]), and revoking it,
 *          optionally erasing its holder's label and contact (the WAL then checkpointed, `secure_delete` being on, so
 *          the erased bytes leave the file at once; the host's own 30-day backups keep a copy up to 30 days more; an
 *          erase is refused while the holder still has another active key: the fix round). A key whose id or hash is
 *          already kept is refused, so a collision never replaces a key. Pure over its store; holds no key.
 * Version: 0.2.0 (the fix round: no erase while another key of the holder is active)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { REQUEST_AHEAD, REQUEST_SECONDS } from "../panel/request";
import { checkpoint, type Store } from "../store";
import type { KeyRequest } from "./request";
import type { IssuePayload, RevokePayload, RotatePayload } from "./request";
import type { z } from "zod";

/** A key write the ledger refuses; `status` is the HTTP status the route answers (400, or 409 for a clash). */
export class KeysRefused extends Error {
  override name = "KeysRefused";
  constructor(
    message: string,
    readonly status: 400 | 409 = 400,
  ) {
    super(message);
  }
}

type KeyRow = { key_id: string; holder_id: string; quota_daily: number; revoked_at: number | null };

export const operatorOf = (wallet: string) => `key:${wallet.slice(0, 12)}`;

/** Keeps the request's nonce in the file, refusing one already kept; the old ones are dropped first. */
function spendNonce(store: Store, r: KeyRequest, now: number): void {
  store.db.run("DELETE FROM used_requests WHERE until <= ?", [now]);
  if (store.db.query("SELECT 1 FROM used_requests WHERE nonce = ?").get(r.nonce))
    throw new KeysRefused("this signed request was already used");
  store.db.run("INSERT INTO used_requests (nonce, until) VALUES (?, ?)", [
    r.nonce,
    r.issuedAt + REQUEST_SECONDS + REQUEST_AHEAD,
  ]);
}

function refuseClash(store: Store, keyId: string, hash: string): void {
  if (store.db.query("SELECT 1 FROM api_keys WHERE key_id = ? OR hash = ?").get(keyId, hash))
    throw new KeysRefused("a key with this id or hash is already kept: make a new key", 409);
}

function activeKey(store: Store, keyId: string): KeyRow {
  const row = store.db
    .query("SELECT key_id, holder_id, quota_daily, revoked_at FROM api_keys WHERE key_id = ?")
    .get(keyId) as KeyRow | null;
  if (row === null) throw new KeysRefused(`no key ${keyId}`);
  if (row.revoked_at !== null) throw new KeysRefused(`the key ${keyId} is already revoked`);
  return row;
}

/** The next holder id: one above the highest kept. */
function nextHolder(store: Store): string {
  const ids = (store.db.query("SELECT holder_id FROM holders").all() as { holder_id: string }[])
    .map((h) => /^holder-([1-9][0-9]*)$/.exec(h.holder_id)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  return `holder-${Math.max(0, ...ids) + 1}`;
}

/** Issues a key: a new holder with its label and contact, and the key's id, hash and quota. */
export function issueKey(store: Store, r: KeyRequest, now: number): { key_id: string; holder_id: string } {
  const p = r.payload as z.infer<typeof IssuePayload>;
  return store.tx(() => {
    spendNonce(store, r, now);
    refuseClash(store, r.subject, p.hash);
    const holder = nextHolder(store);
    store.db.run("INSERT INTO holders (holder_id, label, contact, created_at) VALUES (?, ?, ?, ?)", [
      ...[holder, p.label, p.contact, now],
    ]);
    store.db.run(
      "INSERT INTO api_keys (key_id, hash, holder_id, quota_daily, issued_at, issued_by) VALUES (?, ?, ?, ?, ?, ?)",
      [r.subject, p.hash, holder, p.quota_daily, now, operatorOf(r.wallet)],
    );
    return { key_id: r.subject, holder_id: holder };
  });
}

/** Rotates a key: a new id and hash for the same holder and quota; the old key revoked now, pointing at the new one. */
export function rotateKey(store: Store, r: KeyRequest, now: number): { key_id: string; replaced: string } {
  const p = r.payload as z.infer<typeof RotatePayload>;
  return store.tx(() => {
    spendNonce(store, r, now);
    const old = activeKey(store, r.subject);
    refuseClash(store, p.new_key_id, p.new_hash);
    const by = operatorOf(r.wallet);
    store.db.run(
      "INSERT INTO api_keys (key_id, hash, holder_id, quota_daily, issued_at, issued_by) VALUES (?, ?, ?, ?, ?, ?)",
      [p.new_key_id, p.new_hash, old.holder_id, old.quota_daily, now, by],
    );
    store.db.run("UPDATE api_keys SET revoked_at = ?, revoked_by = ?, replaced_by = ? WHERE key_id = ?", [
      ...[now, by, p.new_key_id, old.key_id],
    ]);
    return { key_id: p.new_key_id, replaced: old.key_id };
  });
}

/** Erases a holder's label and contact (kept: that it existed and when). */
export function eraseHolder(store: Store, holderId: string, now: number): void {
  store.db.run(
    "UPDATE holders SET label = NULL, contact = NULL, erased_at = ? WHERE holder_id = ? AND erased_at IS NULL",
    [now, holderId],
  );
}

/**
 * Revokes a key; with `erase`, its holder's label and contact too (a revoked key's holder may be erased later by the
 * same request on the revoked key). Returns whether the erased bytes left the file (the checkpoint).
 */
export function revokeKey(
  store: Store,
  r: KeyRequest,
  now: number,
): { key_id: string; revoked: boolean; erased: boolean; checkpointed: boolean | null } {
  const p = r.payload as z.infer<typeof RevokePayload>;
  const result = store.tx(() => {
    spendNonce(store, r, now);
    const row = store.db.query("SELECT holder_id, revoked_at FROM api_keys WHERE key_id = ?").get(r.subject) as Pick<
      KeyRow,
      "holder_id" | "revoked_at"
    > | null;
    if (row === null) throw new KeysRefused(`no key ${r.subject}`);
    if (row.revoked_at !== null && !p.erase) throw new KeysRefused(`the key ${r.subject} is already revoked`);
    // An erase only once no other key of the holder answers (the fix round): an active key never loses its holder.
    const other = "SELECT 1 FROM api_keys WHERE holder_id = ? AND revoked_at IS NULL AND key_id != ?";
    if (p.erase && store.db.query(other).get(row.holder_id, r.subject))
      throw new KeysRefused("the holder still has an active key: revoke it first, then erase");
    if (row.revoked_at === null)
      store.db.run("UPDATE api_keys SET revoked_at = ?, revoked_by = ? WHERE key_id = ?", [
        ...[now, operatorOf(r.wallet), r.subject],
      ]);
    if (p.erase) eraseHolder(store, row.holder_id, now);
    return { key_id: r.subject, revoked: row.revoked_at === null, erased: p.erase };
  });
  return { ...result, checkpointed: result.erased ? checkpoint(store) : null };
}
