/**
 * Purpose: the read API's half of the proof between it and the ledger on `POST /v1/keys/use` (Sprint 38's fix round;
 *          services/ledger/src/keys/mac.ts writes the same strings, and services/api/tests/keyed-ledger.test.ts checks
 *          the two agree): the request's HMAC-SHA256(secret, `req|<ts>|<nonce>|<hash>`) and the answer's
 *          HMAC-SHA256(secret, `res|<nonce>|<status>|<key_id>|<quota>|<used>|<day>`), the secret API_KEYS_SECRET_FILE's,
 *          which never travels; a fresh random nonce per request, so a recorded answer never fits another request.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off; its fix round)
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type UseStatus = "ok" | "unknown" | "quota";

const hmac = (secret: string, text: string) => createHmac("sha256", secret).update(text, "utf8").digest("hex");

export const requestMac = (secret: string, ts: number, nonce: string, hash: string) =>
  hmac(secret, `req|${ts}|${nonce}|${hash}`);

export const answerMac = (
  secret: string,
  a: { nonce: string; status: UseStatus; key_id: string; quota: number; used: number; day: string },
) => hmac(secret, `res|${a.nonce}|${a.status}|${a.key_id}|${a.quota}|${a.used}|${a.day}`);

export const newNonce = () => randomBytes(16).toString("hex");

/** Two hex MACs, compared in constant time; anything not a string is false. */
export function sameMac(given: unknown, expected: string): boolean {
  if (typeof given !== "string") return false;
  const [a, b] = [Buffer.from(given, "utf8"), Buffer.from(expected, "utf8")];
  return a.length === b.length && timingSafeEqual(a, b);
}
