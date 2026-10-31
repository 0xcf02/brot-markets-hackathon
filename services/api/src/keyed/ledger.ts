/**
 * Purpose: the keyed API's one question to the ledger, on every keyed request (Sprint 38): `POST /v1/keys/use` with the
 *          presented key's SHA-256 only (never the key, an address or a path), on the ledger's loopback port
 *          (`API_LEDGER_URL`, the Crumbs routes' setting). The ledger looks it up and counts it in one transaction,
 *          so a revocation and a quota apply from the next request: nothing is cached here. Fails closed: the ledger
 *          off, unreachable, slow (1.5 s), answering any other status or shape, or naming another key id than the one
 *          presented, are all `unavailable`, which the routes refuse (503); only a well-formed 401 `unknown_key` is
 *          `unknown` and a well-formed 429 `quota_exhausted` is `quota`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
export const KEY_LEDGER_TIMEOUT_MS = 1_500;

export type KeyUse =
  | { ok: true; keyId: string; quota: number; used: number; day: string }
  | { ok: false; reason: "unknown" | "unavailable" }
  | { ok: false; reason: "quota"; keyId: string; quota: number; used: number; day: string };

export type KeyLedger = (hash: string, keyId: string) => Promise<KeyUse>;

const UNAVAILABLE: KeyUse = { ok: false, reason: "unavailable" };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The counts of an answer, when they are exactly the shape the ledger writes for `keyId`; null otherwise. */
function countsOf(body: unknown, keyId: string): { keyId: string; quota: number; used: number; day: string } | null {
  if (body === null || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  if (b.key_id !== keyId || !whole(b.quota_daily) || !whole(b.used) || typeof b.day !== "string" || !DAY.test(b.day))
    return null;
  return { keyId, quota: b.quota_daily, used: b.used, day: b.day };
}

/** Asks the ledger at `base` (a loopback URL); with no ledger (`off`) every key is refused as unavailable. */
export function createKeyLedger(base: string | null, o: { timeoutMs?: number } = {}): KeyLedger {
  const timeoutMs = o.timeoutMs ?? KEY_LEDGER_TIMEOUT_MS;
  return async (hash, keyId) => {
    if (base === null) return UNAVAILABLE;
    try {
      const answer = await fetch(new URL("/v1/keys/use", base), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hash }),
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await answer.text();
      if (text.length > 4_096) return UNAVAILABLE;
      const body: unknown = JSON.parse(text);
      const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
      if (answer.status === 401 && code === "unknown_key") return { ok: false, reason: "unknown" };
      const counts = countsOf(body, keyId);
      if (answer.status === 429 && code === "quota_exhausted" && counts)
        return { ok: false, reason: "quota", ...counts };
      if (answer.status === 200 && counts && (body as { ok?: unknown }).ok === true) return { ok: true, ...counts };
      return UNAVAILABLE;
    } catch {
      return UNAVAILABLE;
    }
  };
}
