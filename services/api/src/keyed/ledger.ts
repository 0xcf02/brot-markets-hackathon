/**
 * Purpose: the keyed API's one question to the ledger, the last check before the work (Sprint 38): `POST /v1/keys/use`
 *          with the presented key's SHA-256 only (never the key, an address or a path), on the ledger's loopback port
 *          (`API_LEDGER_URL`). Since the fix round each request carries the time, a fresh nonce and its HMAC by the
 *          shared secret, and each answer is believed only with the ledger's HMAC over that nonce and its counts
 *          (keyed/mac.ts): a squatter on the port learns nothing and forges nothing. The ledger looks the key up and
 *          counts it in one transaction, so a revocation and a quota apply from the next request: nothing is cached
 *          here. Fails closed: the ledger off, unreachable, slow (1.5 s), answering any other status or shape, without
 *          or with a wrong HMAC, or naming another key id, are all `unavailable`, which the routes refuse (503).
 * Version: 0.2.0 (the fix round: the HMAC both ways)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { answerMac, newNonce, requestMac, sameMac, type UseStatus } from "./mac";

export const KEY_LEDGER_TIMEOUT_MS = 1_500;

type Counts = { keyId: string; quota: number; used: number; day: string };
export type KeyUse =
  | ({ ok: true } & Counts)
  | { ok: false; reason: "unknown" | "unavailable" }
  | ({ ok: false; reason: "quota" } & Counts);

export type KeyLedger = (hash: string, keyId: string) => Promise<KeyUse>;

const UNAVAILABLE: KeyUse = { ok: false, reason: "unavailable" };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The counts of an answer, when they are exactly the shape the ledger writes for `keyId`; null otherwise. */
function countsOf(body: Record<string, unknown>, keyId: string): Counts | null {
  const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  if (body.key_id !== keyId || !whole(body.quota_daily) || !whole(body.used) || typeof body.day !== "string")
    return null;
  return DAY.test(body.day) ? { keyId, quota: body.quota_daily, used: body.used, day: body.day } : null;
}

/** Asks the ledger at `base` (a loopback URL), proven by `secret`; with no ledger (`off`) every key is unavailable. */
export function createKeyLedger(
  base: string | null,
  secret: string,
  o: { timeoutMs?: number; now?: () => number } = {},
): KeyLedger {
  const timeoutMs = o.timeoutMs ?? KEY_LEDGER_TIMEOUT_MS;
  const now = o.now ?? (() => Math.floor(Date.now() / 1_000));
  return async (hash, keyId) => {
    if (base === null) return UNAVAILABLE;
    const [ts, nonce] = [now(), newNonce()];
    try {
      const answer = await fetch(new URL("/v1/keys/use", base), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash, ts, nonce, mac: requestMac(secret, ts, nonce, hash) }),
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await answer.text();
      if (text.length > 4_096) return UNAVAILABLE;
      const body = JSON.parse(text) as Record<string, unknown> | null;
      if (body === null || typeof body !== "object") return UNAVAILABLE;
      const code = (body.error as { code?: unknown } | undefined)?.code;
      const proven = (status: UseStatus, c: Counts | null) =>
        sameMac(
          body.mac,
          answerMac(secret, {
            ...{ nonce, status, key_id: c?.keyId ?? "", quota: c?.quota ?? 0 },
            ...{ used: c?.used ?? 0, day: c?.day ?? "" },
          }),
        );
      if (answer.status === 401 && code === "unknown_key")
        return proven("unknown", null) ? { ok: false, reason: "unknown" } : UNAVAILABLE;
      const counts = countsOf(body, keyId);
      if (counts === null) return UNAVAILABLE;
      if (answer.status === 429 && code === "quota_exhausted" && proven("quota", counts))
        return { ok: false, reason: "quota", ...counts };
      if (answer.status === 200 && body.ok === true && proven("ok", counts)) return { ok: true, ...counts };
      return UNAVAILABLE;
    } catch {
      return UNAVAILABLE;
    }
  };
}
