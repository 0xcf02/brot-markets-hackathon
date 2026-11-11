/**
 * Purpose: the read API and the ledger prove each other on `POST /v1/keys/use` (Sprint 38's fix round; the red team's
 *          M4, the diff audit's L-1), with a shared secret that never travels: the request carries
 *          HMAC-SHA256(secret, `req|<ts>|<nonce>|<hash>`), which the ledger checks within 30 s of its clock and with a
 *          nonce used once, and the answer carries HMAC-SHA256(secret, `res|<nonce>|<status>|<key_id>|<quota>|<used>|
 *          <day>`), which the API checks before it believes a word. So a process squatting on the ledger's port learns
 *          nothing it could use and can forge no answer. The secret is LEDGER_KEYS_SECRET_FILE's (a systemd credential;
 *          LEDGER_KEYS_SECRET on a development machine), the same value as the API's API_KEYS_SECRET_FILE; at least 32
 *          characters. The API writes the same strings (services/api/src/keyed/mac.ts; a test checks the two agree).
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off; its fix round)
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** How far a request's time may be from the ledger's clock, in seconds. */
export const MAC_WINDOW = 30;
export const MIN_SECRET = 32;

export type UseStatus = "ok" | "unknown" | "quota";

const hmac = (secret: string, text: string) => createHmac("sha256", secret).update(text, "utf8").digest("hex");

export const requestMac = (secret: string, ts: number, nonce: string, hash: string) =>
  hmac(secret, `req|${ts}|${nonce}|${hash}`);

export const answerMac = (
  secret: string,
  a: { nonce: string; status: UseStatus; key_id: string; quota: number; used: number; day: string },
) => hmac(secret, `res|${a.nonce}|${a.status}|${a.key_id}|${a.quota}|${a.used}|${a.day}`);

/** Two hex MACs, compared in constant time. */
export function sameMac(given: string, expected: string): boolean {
  const [a, b] = [Buffer.from(given, "utf8"), Buffer.from(expected, "utf8")];
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The nonces of verified requests, each kept until its window has passed; at most `max`. */
export function createNonceBook(max = 20_000) {
  const seen = new Map<string, number>();
  return {
    /** Takes `nonce` at `now`: false when it was seen, or the book is full. */
    take(nonce: string, now: number): boolean {
      for (const [n, until] of seen) {
        if (until > now) break; // insertion order is time order
        seen.delete(n);
      }
      if (seen.has(nonce) || seen.size >= max) return false;
      seen.set(nonce, now + 2 * MAC_WINDOW);
      return true;
    },
    size: () => seen.size,
  };
}
